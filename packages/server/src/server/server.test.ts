import { describe, it, expect, vi, beforeEach } from "vitest";
import type { BaseEdgePodEngine } from "./do";
import type { RpcRequest } from "../types";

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

type EdgePodStub = {
  executeRpc(
    functionName: string,
    args: unknown,
    rpcCtx: RpcRequest,
  ): ReturnType<BaseEdgePodEngine["executeRpc"]>;
  fetch(request: Request): Promise<Response>;
};

const makeRequest = (path: string, body = {}) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "X-Edgepod-Key": "test-api-key",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

describe("edgePodFetch RPC error status codes", () => {
  let edgePodFetch: (typeof import("./index"))["edgePodFetch"];
  let mockStub: EdgePodStub;
  let mockEnv: {
    EDGEPOD_DO: any;
    EDGEPOD_API_KEY: string;
    EDGEPOD_JWT_AUDIENCE?: string;
    EDGEPOD_JWT_ISSUER?: string;
  };

  beforeEach(async () => {
    vi.resetModules();

    const { edgePodFetch: fetch } = await import("./index");
    edgePodFetch = fetch;

    mockStub = {
      executeRpc: vi.fn(),
      fetch: vi.fn(),
    };

    const mockNamespace = {
      idFromName: vi.fn(() => "test-id"),
      get: vi.fn(() => mockStub),
    };

    mockEnv = {
      EDGEPOD_DO: mockNamespace,
      EDGEPOD_API_KEY: "test-api-key",
    };
  });

  it("returns 404 for NOT_FOUND: errors", async () => {
    mockStub.executeRpc.mockResolvedValue({
      success: false,
      error: "NOT_FOUND: Function not found",
    });

    const response = await edgePodFetch(makeRequest("/rpc/missing"), mockEnv as any, ["missing"]);
    expect(response.status).toBe(404);
  });

  it("returns 401 for UNAUTHORIZED: errors", async () => {
    mockStub.executeRpc.mockResolvedValue({
      success: false,
      error: "UNAUTHORIZED: Bearer token required",
    });

    const response = await edgePodFetch(makeRequest("/rpc/protected"), mockEnv as any, [
      "protected",
    ]);
    expect(response.status).toBe(401);
  });

  it("returns 500 for generic errors", async () => {
    mockStub.executeRpc.mockResolvedValue({
      success: false,
      error: "Something went wrong",
    });

    const response = await edgePodFetch(makeRequest("/rpc/broken"), mockEnv as any, ["broken"]);
    expect(response.status).toBe(500);
  });

  it("returns 429 for RATE_LIMITED: errors", async () => {
    mockStub.executeRpc.mockResolvedValue({
      success: false,
      error: "RATE_LIMITED: ping exceeded 10 requests per 60000ms. Retry in 12s.",
    });

    const response = await edgePodFetch(makeRequest("/rpc/ping"), mockEnv as any, ["ping"]);
    expect(response.status).toBe(429);
  });

  it("returns 404 without waking DO for unknown function", async () => {
    const response = await edgePodFetch(makeRequest("/rpc/nonExistent"), mockEnv as any, [
      "knownFn",
    ]);
    expect(response.status).toBe(404);
    expect(mockStub.executeRpc).not.toHaveBeenCalled();
  });

  it("serves a public health endpoint", async () => {
    const response = await edgePodFetch(
      new Request("http://localhost/_edgepod/health"),
      mockEnv as any,
      [],
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    expect(mockStub.executeRpc).not.toHaveBeenCalled();
  });

  it("passes audience and issuer to JWT verification", async () => {
    mockEnv.EDGEPOD_JWT_AUDIENCE = "edgepod-api";
    mockEnv.EDGEPOD_JWT_ISSUER = "https://auth.example.com";
    mockStub.executeRpc.mockResolvedValue({
      success: true,
      data: null,
      meta: { read: [], changed: [] },
      warnings: [],
    });

    const request = new Request("http://localhost/rpc/protected", {
      method: "POST",
      headers: {
        "X-Edgepod-Key": "test-api-key",
        "Content-Type": "application/json",
        Authorization: "Bearer token",
      },
      body: "{}",
    });

    const response = await edgePodFetch(request, mockEnv as any, ["protected"]);
    expect(response.status).toBe(200);

    const { verifyJwt } = await import("./auth");
    expect(verifyJwt).toHaveBeenCalledWith("token", mockEnv, {
      audience: "edgepod-api",
      issuer: "https://auth.example.com",
    });
  });
});

describe("edgePodFetch CORS", () => {
  let edgePodFetch: (typeof import("./index"))["edgePodFetch"];
  let mockStub: EdgePodStub;
  let mockEnv: {
    EDGEPOD_DO: any;
    EDGEPOD_API_KEY: string;
    EDGEPOD_JWT_AUDIENCE?: string;
    EDGEPOD_JWT_ISSUER?: string;
  };

  beforeEach(async () => {
    vi.resetModules();

    const { edgePodFetch: fetch } = await import("./index");
    edgePodFetch = fetch;

    mockStub = {
      executeRpc: vi.fn(),
      fetch: vi.fn(),
    };

    const mockNamespace = {
      idFromName: vi.fn(() => "test-id"),
      get: vi.fn(() => mockStub),
    };

    mockEnv = {
      EDGEPOD_DO: mockNamespace,
      EDGEPOD_API_KEY: "test-api-key",
    };
  });

  it("returns 204 for OPTIONS preflight with CORS headers", async () => {
    const response = await edgePodFetch(
      new Request("http://localhost/rpc/test", { method: "OPTIONS" }),
      mockEnv as any,
      ["test"],
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, OPTIONS");
    expect(response.headers.get("Access-Control-Max-Age")).toBe("86400");
  });

  it("includes CORS headers on successful RPC response", async () => {
    mockStub.executeRpc.mockResolvedValue({
      success: true,
      data: { id: 1 },
      meta: { read: [], changed: [] },
      warnings: [],
    });

    const response = await edgePodFetch(makeRequest("/rpc/getUser"), mockEnv as any, ["getUser"]);

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("includes CORS headers on 401 error response", async () => {
    const response = await edgePodFetch(
      new Request("http://localhost/rpc/test", {
        method: "POST",
        headers: { "X-Edgepod-Key": "wrong-key" },
      }),
      mockEnv as any,
      ["test"],
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("includes CORS headers on 404 error response", async () => {
    const response = await edgePodFetch(makeRequest("/rpc/unknown"), mockEnv as any, ["known"]);

    expect(response.status).toBe(404);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
