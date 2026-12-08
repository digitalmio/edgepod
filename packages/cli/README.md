# @edgepod/cli

CLI tool to initialize and manage EdgePod projects.

## Prerequisites

You need an existing project with a `package.json`. EdgePod uses it to find your project root, add scripts, and install dependencies.

```bash
pnpm init   # or npm init, bun init, etc.
```

## Initialize

Run this once to scaffold your EdgePod project:

```bash
npx @edgepod/cli init
```

This creates the `edgepod/` directory, generates config files, and installs `@edgepod/cli`, `@edgepod/server`, and `wrangler` as dev dependencies.

## Workflow

After init, all commands are via the scripts added to your `package.json`:

```bash
pnpm edgepod:dev      # Start the dev server (wrangler dev)
pnpm edgepod:schema   # Generate a migration after changing schema.ts
pnpm edgepod:verify   # Check migrations against schema.ts
pnpm edgepod:deploy   # Verify, then deploy to Cloudflare
```

## Schema changes

Migrations are only generated when you ask for them:

```bash
pnpm edgepod:schema
```

This diffs `edgepod/schema.ts` against the migration snapshot, prints the pending SQL, and writes the migration files. If the SQL is destructive (`DROP TABLE`, `DROP COLUMN`, a rename, or a table rebuild), the command asks for approval before writing. In CI, pass `--allow-destructive` explicitly.

`edgepod dev` and `edgepod deploy` never generate migrations. They run `edgepod schema verify`, which replays every migration in `edgepod/.generated/migrations/` into an in-memory SQLite database and compares the result with `schema.ts`. If they differ, the command fails and tells you to run `edgepod schema generate`.

`edgepod deploy` runs the same verification before calling `wrangler deploy`, so a schema/migration mismatch cannot reach production through the normal deploy path. Use `--force` only if you understand the risk.

## Rate limiting

`edgepod/config.ts` contains global and per-function rate limits:

```ts
export const rateLimit = {
  global: { windowMs: 60_000, max: 120 },
  functions: {
    createPost: { windowMs: 60_000, max: 10 },
  },
};
```

Per-function entries override the global policy; `false` disables a function's limit. See `docs/rate-limiting.md` in the repository.

## Commands

| Command                   | Description                                                                |
| ------------------------- | -------------------------------------------------------------------------- |
| `edgepod init`            | Scaffold a new EdgePod project (schema, functions, wrangler config, etc.). |
| `edgepod schema generate` | Diff `schema.ts`, write SQL + journal entries, and verify the result.      |
| `edgepod schema verify`   | Replay migrations and compare the resulting schema with `schema.ts`.       |
| `edgepod dev`             | Start the dev server and verify the schema before running.                 |
| `edgepod deploy`          | Verify migrations, then run `wrangler deploy`.                             |
| `edgepod info`            | Show project info — API key, worker name, deployed URL.                    |

## Requirements

`@edgepod/cli` requires Node.js 24 or newer. Schema verification uses `node:sqlite`, which is available without a flag from Node 24.
