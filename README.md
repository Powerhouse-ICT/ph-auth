# @powerhouse-ict/entra-gate

Microsoft Entra ID sign-in plus a trusted-network allowlist for Next.js apps.
It comes from the foh/EXO pattern: MSAL in the browser, the ID token checked on
the server with `jose`, and an HttpOnly session cookie.

- **Fail closed.** Every request is gated unless `NODE_ENV=development` and
  nothing is configured. A half-configured production app refuses everyone and
  shows the reason, so it never quietly lets people in.
- **No secrets.** Only the tenant id and the SPA client id, which are both public.
- **Spoof-resistant IP allowlist.** It reads `x-real-ip` only on Vercel
  (`VERCEL=1`) or behind a proxy you vouch for (`TRUST_PROXY_HEADERS=1`). It
  never reads `x-forwarded-for`.

## Install

```json
"@powerhouse-ict/entra-gate": "github:Powerhouse-ICT/ph-auth#v0.1.0"
```

Peer dependencies are optional: `@azure/msal-browser` for `./client` and
`react` for `./react`.

## Environment

| Name | Meaning |
|------|---------|
| `NEXT_PUBLIC_MSAL_TENANT_ID` | Entra tenant id (GUID) |
| `NEXT_PUBLIC_MSAL_CLIENT_ID` | SPA app registration client id (GUID) |
| `AUTH_TRUSTED_IP_RANGES` | Optional. CIDRs or hosts, comma or space separated, e.g. `203.0.113.0/24, 2001:db8::/32` |
| `AUTH_ALLOWED_GROUP_IDS` | Optional. Group object ids; the token must carry one of them |
| `TRUST_PROXY_HEADERS` | Optional. `1` means trust `x-real-ip` off Vercel |

## Use (Next 16)

`proxy.ts`:

```ts
import { NextResponse, type NextRequest } from "next/server";
import { createGate } from "@powerhouse-ict/entra-gate/next";

const gate = createGate({
  cookieName: "myapp_id_token",
  appName: "My App",
  publicPaths: { exact: ["/api/health"] },
});

export async function proxy(request: NextRequest) {
  return (await gate(request)) ?? NextResponse.next();
}
```

`app/auth/session/route.ts`:

```ts
import { createSessionRoute } from "@powerhouse-ict/entra-gate/next";
export const { POST, DELETE } = createSessionRoute({ cookieName: "myapp_id_token" });
```

On the sign-in page:

```ts
import { createMsalSession } from "@powerhouse-ict/entra-gate/client";

const session = createMsalSession({
  clientId: process.env.NEXT_PUBLIC_MSAL_CLIENT_ID!,
  tenantId: process.env.NEXT_PUBLIC_MSAL_TENANT_ID!,
});
await session.completeSignIn(returnTo); // redirects to Entra, then posts the token to /auth/session
```

Use `useSessionRefresh` from `./react` in the layout so the cookie stays fresh.

## Behaviour

| Request | API path (`/api/*`) | Page |
|---------|--------------------|------|
| Public path, trusted IP, valid token | through | through |
| No or invalid token | `401` JSON | `302` to `/auth/login?returnTo=…` |
| Valid token, not in an allowed group | `403` JSON | `302` with `reason=not-in-group` |
| Production, nothing configured | `401` JSON | `302` with `reason=sign-in-unavailable` |

A Bearer token wins over the cookie. The session route refuses cross-site posts
and stores only a token that would pass the gate.

## Develop

```sh
npm ci && npm run typecheck && npm test && npm run build && npm run check:ids
```

`dist/` is committed so the package installs from a git tag. CI fails if it
does not match the source. `check:ids` fails if a real GUID or IP range
appears in `dist/` or this README.
