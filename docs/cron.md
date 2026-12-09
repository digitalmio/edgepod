# Cron jobs

Define cron jobs in `edgepod/cron/index.ts`:

```ts
import { createSchedule } from "@edgepod/server";
import type { CronCtx } from "../types";

export const cleanupExpiredSessions = createSchedule("0 */6 * * *", async (ctx: CronCtx) => {
  await ctx.db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
});
```

Schedules are evaluated in **UTC**.

## How multiple jobs run

A Durable Object has exactly **one alarm slot**. EdgePod computes the soonest next run across every cron definition and schedules one alarm for it. When the alarm fires, every cron that is due runs sequentially, then the next alarm is scheduled.

- Multiple cron definitions are supported.
- Jobs due at the same time run one after another; they do not run in parallel.
- A slow handler can delay the next alarm, but the next alarm is scheduled before handlers run, so a job that becomes due during a handler is not skipped.
- Handler errors are logged and do not prevent other due jobs from running.

## Catch-up

The alarm handler looks back **2 minutes**. If an alarm is delayed, at most the first missed run inside that window is executed. Sparse schedules delayed by more than two minutes are skipped.

This is a deliberate 0.1 policy to avoid catch-up storms. A configurable catch-up policy is planned.

## Limits

There is currently no hard limit on the number of cron definitions or minimum interval. Treat crons as production infrastructure: avoid sub-minute schedules unless you have measured the cost, and keep the number of jobs small.

Hard limits and a configurable catch-up policy are planned for a follow-up release.
