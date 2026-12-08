import { buildOpenApi, renderScalarDocs } from "./openapi";

type DocsEnv = {
  EDGEPOD_OPENAPI?: string;
  EDGEPOD_SCALAR?: string;
  EDGEPOD_DOCS_TOKEN?: string;
  EDGEPOD_OPENAPI_TITLE?: string;
  EDGEPOD_OPENAPI_VERSION?: string;
  EDGEPOD_OPENAPI_DESCRIPTION?: string;
};

export const handleDocsRequest = (
  request: Request,
  env: DocsEnv,
  allowedFunctions: string[],
  headers: Record<string, string>,
): Response | null => {
  const url = new URL(request.url);
  const isOpenApi = url.pathname === "/openapi.json";
  const isDocs = url.pathname === "/docs" || url.pathname === "/docs/";
  if (!isOpenApi && !isDocs) return null;

  const openapiEnabled = env.EDGEPOD_OPENAPI === "true";
  const scalarEnabled = env.EDGEPOD_SCALAR === "true";
  const docsToken = env.EDGEPOD_DOCS_TOKEN?.trim() || null;
  const enabled = isOpenApi ? openapiEnabled : scalarEnabled && openapiEnabled;

  if (!enabled) {
    return new Response("Not Found", { status: 404, headers });
  }

  if (docsToken) {
    const provided = isOpenApi
      ? (request.headers.get("X-Edgepod-Docs-Token") ?? url.searchParams.get("token"))
      : url.searchParams.get("token");
    if (provided !== docsToken) {
      return new Response("Unauthorized", { status: 401, headers });
    }
  }

  if (isOpenApi) {
    const spec = buildOpenApi(allowedFunctions, {
      title: env.EDGEPOD_OPENAPI_TITLE,
      version: env.EDGEPOD_OPENAPI_VERSION,
      description: env.EDGEPOD_OPENAPI_DESCRIPTION,
    });
    return Response.json(spec, {
      headers: {
        ...headers,
        "cache-control": docsToken ? "no-store" : "public, max-age=60",
      },
    });
  }

  const token = url.searchParams.get("token");
  const specUrl = token ? `/openapi.json?token=${encodeURIComponent(token)}` : "/openapi.json";
  return new Response(
    renderScalarDocs({
      title: env.EDGEPOD_OPENAPI_TITLE ?? "EdgePod API",
      specUrl,
    }),
    {
      headers: {
        ...headers,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
};
