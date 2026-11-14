// This is where you define your Edgepod functions!
// These are the functions that will be executed on the Edgepod server and can be called from your frontend or other clients.
// Just make sure to export them so they can be used by the Edgepod runtime.

import type { Ctx } from "../types";
import { count, eq } from "@edgepod/server/schema";
import * as schema from "../schema";
import { todos } from "./todos";

const MAX_TODOS = 50;

const allowedPriority = ["high", "medium", "low"] as const;
type AllowedPriority = (typeof allowedPriority)[number];

export const getAvailableTodoOptions = async () => {
  return todos;
};

export const getTodos = async (ctx: Ctx) => ctx.db.select().from(schema.todos);

export const addTodo = async (
  ctx: Ctx,
  args: { title: string; priority: AllowedPriority; isCompleted: boolean },
) => {
  if (!todos.includes(args.title)) {
    throw new Error("Invalid title");
  }
  if (!allowedPriority.includes(args.priority)) {
    throw new Error("Invalid priority");
  }

  // check how many todos we got already
  const total = await ctx.db
    .select({ count: count() })
    .from(schema.todos)
    .then((res) => res[0]?.count);

  if (total >= MAX_TODOS) {
    throw new Error("Max todos on the list reached. Delete old entries first.");
  }

  return ctx.db.insert(schema.todos).values(args).returning();
};

export const markTodoCompleted = async (ctx: Ctx, args: { id: number; isCompleted: boolean }) =>
  ctx.db
    .update(schema.todos)
    .set({ isCompleted: args.isCompleted })
    .where(eq(schema.todos.id, args.id))
    .returning();

export const deleteTodo = async (ctx: Ctx, args: { id: number }) =>
  ctx.db.delete(schema.todos).where(eq(schema.todos.id, args.id)).returning();
