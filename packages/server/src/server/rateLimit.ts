import type { SqlStorage } from "@cloudflare/workers-types";
import type { RateLimitOptions, RateLimitPolicy } from "../types";

const TABLE = "_edgepod_rate_limits";

export type RateLimitIdentity = {
  sessionId: string;
  user: Record<string, unknown> | null;
  headers: Record<string, string>;
};

export class RateLimiter {
  private tableReady = false;
  private firstCheck = true;
  private checks = 0;

  constructor(private readonly sql: SqlStorage) {}

  private policy(options: RateLimitOptions, functionName: string): RateLimitPolicy | null {
    const policy = options.functions?.[functionName] ?? options.global;
    if (!policy || policy.windowMs <= 0 || policy.max <= 0) return null;
    return policy;
  }

  private ensureTable() {
    if (this.tableReady) return;

    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS ${TABLE} (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        reset_at INTEGER NOT NULL
      )`,
    );
    this.tableReady = true;
  }

  private maybePrune(now: number) {
    this.checks += 1;
    if (this.checks % 100 !== 0) return;

    this.sql.exec(`DELETE FROM ${TABLE} WHERE reset_at <= ?`, now);
  }

  check(
    options: RateLimitOptions,
    functionName: string,
    identity: RateLimitIdentity,
  ): string | null {
    const policy = this.policy(options, functionName);
    if (!policy) return null;

    this.ensureTable();

    const now = Date.now();
    if (this.firstCheck) {
      this.firstCheck = false;
      this.sql.exec(`DELETE FROM ${TABLE} WHERE reset_at <= ?`, now);
    }

    const subject = typeof identity.user?.sub === "string" ? identity.user.sub : null;
    const ip =
      identity.headers["cf-connecting-ip"] ??
      identity.headers["x-forwarded-for"]?.split(",")[0]?.trim();
    const bucketIdentity = subject ? `user:${subject}` : `ip:${ip || identity.sessionId}`;
    const key = `${functionName}:${bucketIdentity}`;

    const rows = this.sql
      .exec<{ count: number; reset_at: number }>(
        `SELECT count, reset_at FROM ${TABLE} WHERE key = ?`,
        key,
      )
      .toArray();
    const row = rows[0];

    if (!row || row.reset_at <= now) {
      this.sql.exec(
        `INSERT INTO ${TABLE} (key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
        key,
        now + policy.windowMs,
      );
      this.maybePrune(now);
      return null;
    }

    if (row.count >= policy.max) {
      const retrySeconds = Math.max(1, Math.ceil((row.reset_at - now) / 1000));
      return (
        `RATE_LIMITED: ${functionName} exceeded ${policy.max} requests ` +
        `per ${policy.windowMs}ms. Retry in ${retrySeconds}s.`
      );
    }

    this.sql.exec(`UPDATE ${TABLE} SET count = count + 1 WHERE key = ?`, key);
    this.maybePrune(now);
    return null;
  }
}
