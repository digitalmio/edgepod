import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: vi.fn(function (this: { ctx: unknown; env: unknown }, ctx: unknown, env: unknown) {
    this.ctx = ctx;
    this.env = env;
  }),
}));

vi.mock("./auth", () => ({
  verifyJwt: vi.fn(async () => ({ isErr: () => false, value: { sub: "user-123" } })),
  initJwtSigner: vi.fn(async () => ({ match: vi.fn() })),
  getJwtSigner: vi.fn(() => null),
}));

vi.mock("../tools/hashTableName", () => ({
  hashMetaTableNames: vi.fn((names: string[]) => names),
}));

describe("edgePodFetch API docs", () => {
  let edgePodFetch: (typeof import("./index"))["edgePodFetch"];
  let mockEnv: Record<string, unknown>;

  const makeBaseEnv = () => {
    const mockStub = { executeRpc: vi.fn(), fetch: vi.fn() };
    return {
      EDGEPOD_DO: {
        idFromName: vi.fn(() => "test-id"),
        get: vi.fn(() => mockStub),
      },
      EDGEPOD_API_KEY: "test-api-key",
    } as Record<string, unknown>;
  };

  beforeEach(async () => {
    vi.resetModules();
    const { edgePodFetch: fetch } = await import("./index");
    edgePodFetch = fetch;
    mockEnv = makeBaseEnv();
  });

  it("hides /openapi.json when docs are disabled", async () => {
    const response = await edgePodFetch(
      new Request("http://localhost/openapi.json"),
      mockEnv as any,
      ["getUser"],
    );
    expect(response.status).toBe(404);
  });

  it("serves an OpenAPI document for allowed functions", async () => {
    mockEnv.EDGEPOD_OPENAPI = "true";

    const response = await edgePodFetch(
      new Request("http://localhost/openapi.json"),
      mockEnv as any,
      ["getUser", "createPost"],
    );

    expect(response.status).toBe(200);
    const spec = (await response.json()) as any;
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths)).toEqual(["/rpc/getUser", "/rpc/createPost"]);
    expect(spec.components.securitySchemes.edgepodKey.name).toBe("X-Edgepod-Key");
  });

  it("uses configured title and version", async () => {
    mockEnv.EDGEPOD_OPENAPI = "true";
    mockEnv.EDGEPOD_OPENAPI_TITLE = "Acme API";
    mockEnv.EDGEPOD_OPENAPI_VERSION = "2.3.4";

    const response = await edgePodFetch(
      new Request("http://localhost/openapi.json"),
      mockEnv as any,
      ["getUser"],
    );

    const spec = (await response.json()) as any;
    expect(spec.info.title).toBe("Acme API");
    expect(spec.info.version).toBe("2.3.4");
  });

  it("requires the spec before serving the Scalar UI", async () => {
    mockEnv.EDGEPOD_SCALAR = "true";

    const response = await edgePodFetch(new Request("http://localhost/docs"), mockEnv as any, [
      "getUser",
    ]);
    expect(response.status).toBe(404);
  });

  it("serves the Scalar UI when enabled", async () => {
    mockEnv.EDGEPOD_OPENAPI = "true";
    mockEnv.EDGEPOD_SCALAR = "true";

    const response = await edgePodFetch(new Request("http://localhost/docs"), mockEnv as any, [
      "getUser",
    ]);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("@scalar/api-reference");
    expect(html).toContain('url: "/openapi.json"');
  });

  it("protects both endpoints with EDGEPOD_DOCS_TOKEN", async () => {
    mockEnv.EDGEPOD_OPENAPI = "true";
    mockEnv.EDGEPOD_SCALAR = "true";
    mockEnv.EDGEPOD_DOCS_TOKEN = "s3cret";

    const unauthSpec = await edgePodFetch(
      new Request("http://localhost/openapi.json"),
      mockEnv as any,
      ["getUser"],
    );
    expect(unauthSpec.status).toBe(401);

    const unauthDocs = await edgePodFetch(new Request("http://localhost/docs"), mockEnv as any, [
      "getUser",
    ]);
    expect(unauthDocs.status).toBe(401);

    const headerSpec = await edgePodFetch(
      new Request("http://localhost/openapi.json", {
        headers: { "X-Edgepod-Docs-Token": "s3cret" },
      }),
      mockEnv as any,
      ["getUser"],
    );
    expect(headerSpec.status).toBe(200);
    expect(headerSpec.headers.get("cache-control")).toBe("no-store");

    const queryDocs = await edgePodFetch(
      new Request("http://localhost/docs?token=s3cret"),
      mockEnv as any,
      ["getUser"],
    );
    expect(queryDocs.status).toBe(200);
    expect(await queryDocs.text()).toContain('url: "/openapi.json?token=s3cret"');
  });
});
