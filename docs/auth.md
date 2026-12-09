# Authentication

EdgePod does not host users or issue accounts in 0.1. It verifies JWTs and exposes the decoded claims as `ctx.user`. That keeps authentication pluggable: Clerk, Auth0, Supabase, your own service, or a local ES256 key pair.

## Modes

| Mode        | How it works                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| None        | No JWT verification. Every request is anonymous.                                                                             |
| Remote JWKS | EdgePod verifies tokens against a provider's JWKS URL.                                                                       |
| Local JWKS  | EdgePod generates an ES256 key pair, serves the public key at `/.well-known/jwks.json`, and signs tokens with `ctx.signJwt`. |

The publishable API key (`EDGEPOD_API_KEY`) authenticates the app, not the user. It is embedded in clients and is not a secret. In `none` mode, anyone with the API key can call every unprotected function.

## Audience and issuer

When using JWTs, verify the intended audience and issuer:

```json
{
  "vars": {
    "EDGEPOD_JWKS_URL": "https://your-provider/.well-known/jwks.json",
    "EDGEPOD_JWT_AUDIENCE": "edgepod-api",
    "EDGEPOD_JWT_ISSUER": "https://your-provider/"
  }
}
```

EdgePod passes these to `jose`'s `jwtVerify`. Without them, any token signed by the configured key set is accepted, regardless of which app it was issued for. Set both whenever your provider supports them.

## Protecting functions

The generated `edgepod/middlewares.ts` includes a `withAuth` middleware:

```ts
export const getMyDetails = withAuth(async (ctx) => {
  return ctx.user;
});
```

Prefer middleware or explicit checks in each function. There is no implicit "all functions require auth" switch; exported functions are the security boundary.

## Local JWTs

In local mode, `ctx.signJwt(claims, expiresIn)` signs an ES256 token with the private key in `edgepod/.env`. The public key is generated into `edgepod/.generated/public/.well-known/jwks.json`.

- Never commit `edgepod/.env`.
- The local key ID is currently fixed (`edgepod-local-key`). Rotating the key pair requires regenerating the key files and redeploying.
- Keep token lifetimes short; EdgePod does not implement refresh tokens or revocation.

## What is not included

Hosted sign-up/sign-in, sessions, magic links, OAuth flows, MFA, password reset, user management, and revocation are intentionally out of scope for 0.1.
