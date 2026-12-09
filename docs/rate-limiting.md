# Rate limiting

EdgePod supports a global default policy plus per-function overrides. Configuration lives in `edgepod/config.ts`:

```ts
import type { RateLimitOptions } from "@edgepod/server";

export const rateLimit: RateLimitOptions = {
  global: { windowMs: 60_000, max: 120 },
  functions: {
    createPost: { windowMs: 60_000, max: 10 },
    expensiveReport: false,
  },
};
```

## Resolution rules

- `functions.<name>` overrides `global`.
- `false` disables the limit for that function.
- `global` is the default policy **per function**, not a shared bucket across all functions.
- If both are missing, the function is unlimited.

## Identity

Buckets are keyed by function name plus, in order:

1. `user.sub` from a verified JWT
2. `cf-connecting-ip`
3. `x-forwarded-for` (first value)
4. the EdgePod session ID

Authenticated users get stable per-user limits. Anonymous callers are limited by IP or session.

## Behaviour

- Limits are checked before the function handler runs.
- A blocked request returns `429` with an error starting with `RATE_LIMITED:` and a retry hint.
- Counters are stored in the internal `_edgepod_rate_limits` table, so they survive Durable Object restarts.
- Expired counters are pruned periodically.
- Rate-limit state is separate from your schema and migrations.

## Limitations

- The limiter runs inside the app Durable Object. This is deliberate for 0.1: no extra DO hop and no separate single point of failure.
- A future version may move the limiter to a dedicated Durable Object or gateway-level service for multi-DO deployments.
- Rate limiting adds a small storage write per request when enabled. Keep the global default modest.

## Existing projects

New projects created by `edgepod init` import `rateLimit` into the generated server automatically. Projects created before rate limiting was added need to connect it manually:

1. Create `edgepod/config.ts` with the `rateLimit` export shown above.
2. In `edgepod/.generated/server.ts`, add:

   ```ts
   import { rateLimit } from "../config";

   export class EdgePodEngine extends BaseEdgePodEngine {
     // ...existing fields...
     protected override rateLimit = rateLimit;
   }
   ```

3. Redeploy.

Rerunning `edgepod init` does not overwrite existing generated files, so the manual step is required for older projects.
