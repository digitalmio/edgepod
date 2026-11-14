/// <reference types="./.generated/cloudflare-env" />
import * as schema from "./schema";
import type { CronContext, EdgePodContext } from "@edgepod/server";

// Request lifecycle variables available in your functions.
// Override them per function by passing a second generic argument to Ctx.
type Variables = {
  traceId: string;
};

// The user object available in your functions via ctx.user, from the decoded JWT.
type User = {
  id: string;
  isAdmin: boolean;
} | null;

export type Ctx<TVariables extends Record<string, unknown> = Variables> = EdgePodContext<
  typeof schema,
  Env,
  TVariables,
  User
>;

export type CronCtx = CronContext<typeof schema, Env>;
