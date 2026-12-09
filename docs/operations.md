# Operations

## Health check

```bash
curl https://your-worker.example.com/_edgepod/health
```

Returns `{ "ok": true, "version": "..." }` without waking the Durable Object. It is public and intentionally contains no sensitive data.

## Deploy gate

`edgepod deploy` runs `edgepod schema verify` before calling `wrangler deploy`. If migrations do not reproduce `schema.ts`, the deploy is blocked. `--force` bypasses the gate and should be treated as an incident-level action.

Running `wrangler deploy` directly bypasses this check.

## Backups and point-in-time recovery

SQLite-backed Durable Objects have automatic point-in-time recovery (PITR) for the last **30 days**. PITR covers both SQL rows and KV data for the object.

Cloudflare exposes bookmarks through the DO storage API:

```ts
const DAY_MS = 24 * 60 * 60 * 1000;
const bookmark = await this.ctx.storage.getBookmarkForTime(Date.now() - 2 * DAY_MS);
await this.ctx.storage.onNextSessionRestoreBookmark(bookmark);
```

`onNextSessionRestoreBookmark()` schedules the restore for the next session, so the restore happens before the object handles new requests.

Cloudflare CLI 1.0 also adds `cf durable-objects export`, which downloads a SQLite-backed Durable Object database as a single SQLite file without waking the object. Use it for offline backups. See the Cloudflare CLI docs for the exact command form.

EdgePod does not yet expose a CLI restore command. For 0.1, restore is an operational procedure:

1. Identify the target time / bookmark.
2. Add a temporary protected admin code path or use the Cloudflare API/tooling to invoke `onNextSessionRestoreBookmark`.
3. Verify the restored schema/data.
4. Redeploy the matching worker version.

Test the restore procedure before you have production data.

## Rollback

Migrations are forward-only. There are no down migrations.

- To roll back code, deploy the previous worker version.
- If the previous code expects an older schema, restore the database to a point before the migration first.
- Do not roll back the worker while leaving a newer schema in place unless you have verified compatibility.

## Limits

- **One Durable Object** holds the database and handles requests for the app. There is one writer.
- **One alarm** can be scheduled per DO. Multiple cron definitions share that slot.
- Queries are capped at **1,000 rows** by the tracked database proxy.
- Bulk inserts are capped at **1,000 rows** per call.
- Raw `db.run()`, `db.get()`, and similar methods are blocked on `ctx.db`.
- Durable Object storage, CPU, and request limits apply; see the Cloudflare Durable Objects limits documentation.

Document these limits for your users and monitor usage before scaling traffic.

## Logs

- Use `ctx.log` inside functions and cron jobs. It binds a trace ID per request.
- Use `wrangler tail` for live Worker logs.
- Cron failures are logged with the cron name and do not stop other cron jobs in the same alarm.

## Crons

See the cron notes in the main README or `docs/cron.md` (added with the 0.1 hardening).
