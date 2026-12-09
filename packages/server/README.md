# @edgepod/server

Server component for EdgePod. Provides the `edgePodFetch` handler, `BaseEdgePodEngine` Durable Object, and Drizzle-based schema builders for building reactive, edge-hosted backends on Cloudflare Workers.

## Install

```bash
pnpm add @edgepod/server
```

## Workflow

After running `edgepod init`, the server entrypoint is **100% auto-generated** in `edgepod/.generated/server.ts`. You do not need to edit it.

Your day-to-day work is just:

1. Define tables in `edgepod/schema.ts`
2. Define functions in `edgepod/functions/index.ts`
3. Run `edgepod schema generate` after schema changes
4. Run `pnpm edgepod:deploy` to ship

> Never edit files in `edgepod/.generated/` — they are overwritten by the CLI.

## Schema Exports

Import schema builders from `@edgepod/server/schema` — safe to use in Node.js (CLI tooling, migrations) and Workers:

```ts
import { table, text, integer, eq, sql } from "@edgepod/server/schema";
```

## Data Residency

Pass jurisdiction or location hints to `edgePodFetch` in your generated server file:

```ts
edgePodFetch(request, env, Object.keys(functions), { jurisdiction: "eu" });
```

## Rate limiting

Configure global defaults and per-function overrides in `edgepod/config.ts`:

```ts
import type { RateLimitOptions } from "@edgepod/server";

export const rateLimit: RateLimitOptions = {
  global: { windowMs: 60_000, max: 120 },
  functions: {
    createPost: { windowMs: 60_000, max: 10 },
  },
};
```

Per-function entries override the global policy. `false` disables the limit for a function. See `docs/rate-limiting.md` in the repository.

## JWT audience and issuer

When verifying JWTs, set `EDGEPOD_JWT_AUDIENCE` and `EDGEPOD_JWT_ISSUER` in `edgepod/wrangler.json`. Without them, any token signed by the configured JWKS is accepted. See `docs/auth.md`.

## Health

`GET /_edgepod/health` returns `{ ok: true, version }` without waking the Durable Object.
