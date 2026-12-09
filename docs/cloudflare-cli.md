# Cloudflare CLI (`cf`) migration

EdgePod 0.1 uses **Wrangler**. `edgepod dev`, `edgepod deploy`, and the generated `edgepod:types` script call the Wrangler CLI, and generated projects contain `edgepod/wrangler.json`.

Cloudflare now recommends `cf` as the default CLI for new and existing projects. Wrangler remains supported during its maintenance window, but new Cloudflare projects will increasingly be `cf` projects.

## Current status

`cf` uses `cloudflare.config.ts` and offers `cf migrate` for Wrangler projects. EdgePod does not yet generate `cloudflare.config.ts` or invoke `cf`, so an EdgePod 0.1 project should stay on Wrangler.

`cf` 1.0 also requires a newer Node.js 24 line (24.22+) than EdgePod's current floor, so adopting it is a deliberate prerequisite bump, not just a command rename.

If you migrate manually:

1. Run `cf migrate --dry-run`, then `cf migrate`.
2. Resolve the TODOs in `cloudflare.config.ts`.
3. Update scripts that call `wrangler dev`, `wrangler deploy`, or `wrangler types`.
4. Verify with `cf build` and `cf deploy --dry-run`.

EdgePod's CLI will still call Wrangler until `cf` support is added, so a manual migration is not yet a supported EdgePod workflow.

## Version requirement

`cf` requires Wrangler `4.163.0` or newer for `cf dev`, `cf build`, and `cf deploy`. EdgePod 0.1 pins `wrangler@^4.172.0`.

## Planned

Post-0.1:

- Generate a typed `cloudflare.config.ts` in `edgepod init`.
- Detect existing `wrangler.json` vs `cloudflare.config.ts`.
- Run `cf dev` / `cf deploy` when the project is on `cf`.
- Update the generated scripts and docs.
