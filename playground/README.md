# EdgePod playground

A small todo app demonstrating EdgePod queries, mutations, realtime status updates, and a Durable Object SQLite backend.

## Run

```sh
pnpm install

# terminal 1 — EdgePod server (Wrangler + Durable Object)
pnpm --filter playground edgepod:dev

# terminal 2 — Vite frontend
pnpm --filter playground dev
```

The app expects the EdgePod server at `http://localhost:8989` and reads `VITE_EDGEPOD_API_KEY` from `playground/.env`.

## Layout

- `src/` — React frontend. `App.tsx` is the todo UI; `components/ui/` is shadcn-managed and should not be edited.
- `edgepod/schema.ts` — database schema.
- `edgepod/functions/` — server functions callable from the frontend.
- `edgepod/types.ts` — context types for functions.
- `edgepod/.generated/` — generated server entrypoint, migrations, and environment types.

## Scripts

- `pnpm --filter playground build` — type-check and build the frontend.
- `pnpm --filter playground edgepod:migrate` — regenerate migrations from `schema.ts`.
- `pnpm --filter playground edgepod:types` — regenerate Cloudflare environment types.
- `pnpm --filter playground edgepod:deploy` — migrate and deploy the EdgePod worker.
