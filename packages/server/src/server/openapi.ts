export type OpenApiInfo = {
  title?: string | undefined;
  version?: string | undefined;
  description?: string | undefined;
};

const errorSchema = {
  type: "object",
  required: ["success", "error"],
  properties: {
    success: { type: "boolean", example: false },
    error: { type: "string" },
  },
} as const;

const responseSchema = {
  type: "object",
  required: ["success"],
  properties: {
    success: { type: "boolean", example: true },
    data: {},
    _meta: { $ref: "#/components/schemas/RpcMeta" },
    warnings: {
      type: "array",
      items: { type: "string" },
    },
  },
} as const;

/**
 * Builds a minimal OpenAPI document from the exported EdgePod functions.
 *
 * EdgePod function arguments are TypeScript types, which are erased at runtime.
 * The 0.1 document therefore describes the RPC envelope and function names, not
 * the exact argument schemas. Add precise schemas later with a custom spec.
 */
export function buildOpenApi(functionNames: string[], info: OpenApiInfo = {}) {
  const paths: Record<string, unknown> = {};

  for (const name of functionNames) {
    paths[`/rpc/${name}`] = {
      post: {
        tags: ["RPC"],
        summary: name,
        operationId: name,
        description: `Calls the exported EdgePod function \`${name}\`.`,
        security: [{ edgepodKey: [] }],
        requestBody: {
          required: false,
          description:
            "Arguments for the function's second parameter. The schema is generic in 0.1.",
          content: {
            "application/json": {
              schema: { type: "object", additionalProperties: true },
            },
          },
        },
        responses: {
          "200": {
            description: "RPC result.",
            content: {
              "application/json": { schema: responseSchema },
            },
          },
          "400": {
            description: "Invalid request body.",
            content: { "application/json": { schema: errorSchema } },
          },
          "401": {
            description: "Missing or invalid EdgePod API key.",
            content: { "application/json": { schema: errorSchema } },
          },
          "404": {
            description: "The function does not exist.",
            content: { "application/json": { schema: errorSchema } },
          },
          "500": {
            description: "The function threw an error.",
            content: { "application/json": { schema: errorSchema } },
          },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: info.title ?? "EdgePod API",
      version: info.version ?? "0.1.0",
      description:
        info.description ??
        "Generated EdgePod RPC API. The request body contains the function's arguments; the response envelope is { success, data, _meta, warnings }.",
    },
    servers: [{ url: "/" }],
    tags: [{ name: "RPC", description: "Exported EdgePod functions." }],
    components: {
      securitySchemes: {
        edgepodKey: {
          type: "apiKey",
          in: "header",
          name: "X-Edgepod-Key",
          description: "The project's publishable EdgePod API key.",
        },
      },
      schemas: {
        RpcMeta: {
          type: "object",
          properties: {
            t: {
              type: "array",
              description: "Hashed table names read or changed by the call.",
              items: { type: "string" },
            },
          },
        },
        RpcResponse: responseSchema,
        Error: errorSchema,
      },
    },
    paths,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderScalarDocs(options: { title: string; specUrl: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(options.title)}</title>
  <style>html,body,#app{margin:0;min-height:100%;}body{background:#fff;}</style>
</head>
<body>
  <div id="app"></div>
  <script type="module">
    import { createApiReference } from "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.87.0/esm.js";
    createApiReference("#app", {
      url: ${JSON.stringify(options.specUrl)},
      theme: "default",
      darkMode: false,
      layout: "classic"
    });
  </script>
</body>
</html>`;
}
