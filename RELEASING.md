# Releasing

## Pre-release checklist

Run from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm check:packages
pnpm smoke
```

Also run a packed-package smoke test locally before a public release:

```bash
pnpm --filter @edgepod/cli pack
pnpm --filter @edgepod/server pack
pnpm --filter @edgepod/client pack
```

Install the resulting tarballs into a temporary project and confirm `edgepod init`, `edgepod schema generate`, `edgepod schema verify`, and `edgepod deploy` work.

## Versioning

1. Update `version` in `packages/*/package.json` using semver.
2. Commit the version bumps.
3. Tag the commit:
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```

The `Release` workflow publishes all `@edgepod/*` packages with public access and npm provenance.

## Requirements

- The npm organization `@edgepod` must exist.
- Configure `NPM_TOKEN` as a repository secret, or configure npm trusted publishing for the repository.
- The workflow runs on tags matching `v*`.
