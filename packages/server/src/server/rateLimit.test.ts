// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DurableObjectState } from "@cloudflare/workers-types";
import type { RpcRequest } from "../types";
import { createTestDb } from "../test-utils/createTestDb";

vi.mock("cloudflare:workers", () => ({
  DurableObject: vi.fn(function (this: { ctx: unknown; env: unknown }, ctx: unknown, env: unknown) {
    this.ctx = ctx;
    this.env = env;
  }),
}));

vi.stubGlobal(
  "WebSocketRequestResponsePair",
  class {
    constructor(
      public request: string,
      public response: string,
    ) {}
  },
);

vi.mock("./auth", () => ({
  initJwtSigner: vi.fn(async () => ({ match: vi.fn() })),
  getJwtSigner: vi.fn(() => null),
}));

vi.mock("./logger", () => ({
  initLogger: vi.fn(),
  createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));

vi.mock("../tools/createTrackedDb", () => ({
  createTrackedDb: vi.fn(() => ({})),
}));

vi.mock("../tools/buildCascadeGraph", () => ({
  buildCascadeGraph: vi.fn(() => new Map()),
}));

vi.mock("../tools/hashTableName", () => ({
  hashMetaTableNames: vi.fn((names: string[]) => names),
  hashTableName: vi.fn((name: string) => name),
}));

const makeEngine = async () => {
  const { BaseEdgePodEngine } = await import("./do");
  const { storage } = createTestDb({});
  const ctx = {
    storage,
    setWebSocketAutoResponse: vi.fn(),
    blockConcurrencyWhile: vi.fn(async (fn: () => Promise<void>) => {
      await fn();
    }),
    getWebSockets: vi.fn(() => []),
  } as unknown as DurableObjectState;

  const engine = new BaseEdgePodEngine(ctx, {} as Cloudflare.Env);
  (engine as any).userFunctions = { ping: async () => "pong" };
  return engine;
};

const call = (engine: any, session = "s1", user: Record<string, unknown> | null = null) => {
  const rpcCtx: RpcRequest = {
    headers: { "x-edgepod-session-id": session },
    user,
    traceId: "test",
    reactive: false,
  };

  return engine.executeRpc("ping", {}, rpcCtx);
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rate limiting", () => {
  it("applies the global limit per function and identity", async () => {
    const engine = await makeEngine();
    (engine as any).rateLimit = { global: { windowMs: 60_000, max: 2 } };

    expect((await call(engine)).success).toBe(true);
    expect((await call(engine)).success).toBe(true);

    const blocked = await call(engine);
    expect(blocked.success).toBe(false);
    expect(blocked.success ? "" : blocked.error).toContain("RATE_LIMITED:");

    vi.setSystemTime(new Date("2026-01-01T00:01:01Z"));
    expect((await call(engine)).success).toBe(true);
  });

  it("lets a function override the global limit", async () => {
    const engine = await makeEngine();
    (engine as any).rateLimit = {
      global: { windowMs: 60_000, max: 1 },
      functions: { ping: { windowMs: 60_000, max: 3 } },
    };

    expect((await call(engine)).success).toBe(true);
    expect((await call(engine)).success).toBe(true);
    expect((await call(engine)).success).toBe(true);
    expect((await call(engine)).success).toBe(false);
  });

  it("disables a function limit with false", async () => {
    const engine = await makeEngine();
    (engine as any).rateLimit = {
      global: { windowMs: 60_000, max: 1 },
      functions: { ping: false },
    };

    expect((await call(engine)).success).toBe(true);
    expect((await call(engine)).success).toBe(true);
  });

  it("uses separate buckets for different users", async () => {
    const engine = await makeEngine();
    (engine as any).rateLimit = { global: { windowMs: 60_000, max: 1 } };

    expect((await call(engine, "s1", { sub: "alice" })).success).toBe(true);
    expect((await call(engine, "s1", { sub: "alice" })).success).toBe(false);
    expect((await call(engine, "s1", { sub: "bob" })).success).toBe(true);
  });
});
