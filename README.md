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

Install the release tarball over plain https:

```json
"@powerhouse-ict/entra-gate": "https://github.com/Powerhouse-ICT/ph-auth/releases/download/v0.1.0/powerhouse-ict-entra-gate-0.1.0.tgz"
```

It needs no registry token, no git and no ssh key, so it installs in slim Docker
images and on CI runners. Avoid the `github:Powerhouse-ICT/ph-auth#v0.1.0` form:
npm records it in the lockfile as `git+ssh://…`, which fails where there is no ssh
key, and it needs `git` in the image.

Peer dependencies are optional: `@azure/msal-browser` for `./client` and
`react` for `./react`.

## Environment

| Name | Meaning |
|------|---------|
| `NEXT_PUBLIC_MSAL_TENANT_ID` | Entra tenant id (GUID) |
| `NEXT_PUBLIC_MSAL_CLIENT_ID` | SPA app registration client id (GUID) |
| `AUTH_TRUSTED_IP_RANGES` | Optional. CIDRs or hosts, comma or space separated, e.g. `203.0.113.0/24, 2001:db8::/32` |
| `AUTH_ALLOWED_GROUP_IDS` | Optional. Group object ids (GUIDs, any case); the token must carry one of them. Users in more than 200 groups get no `groups` claim from Entra: emit only groups assigned to the app, or they are refused with `reason=groups-overage` |
| `TRUST_PROXY_HEADERS` | Optional. `1` means trust `x-real-ip` off Vercel. Set it only when every request reaches the app through a proxy that **overwrites** `x-real-ip` with the connecting address (nginx: `proxy_set_header X-Real-IP $remote_addr;`). A proxy that passes a client's own header through lets anyone off-network claim an office address and skip sign-in |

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

// Optional: skip the proxy for build output. The gate already treats
// /_next/static/ as public, so this only saves work. Do NOT skip /_next/image:
// the image optimiser fetches whatever local URL it is given, so it stays gated.
export const config = { matcher: ["/((?!_next/static|favicon.ico).*)"] };
```

The redirect to the sign-in page is an absolute URL built from `request.url`
(Next's proxy adapter needs one, and sends a same-origin redirect to the browser
as a relative path, so a TLS proxy's public host is kept). The session route judges same-site from the browser's `Origin` against `Host`, so an
app behind a TLS proxy (where `request.url` is the server's bind address) works
as long as the proxy passes the public `Host` through. A `protect` test is asked
about the raw path and the percent-decoded one, so `/%61dmin` is gated like `/admin`.
The background refresh posts `{ idToken, refresh: true }`. Sign-out (DELETE) leaves a
`<cookieName>_signed_out` marker that refuses those refreshes, so signing out in one
tab is not undone by another tab's timer; a cookie that merely lapsed is still renewed,
and the next real sign-in clears the marker. A refresh also renews only the session it
belongs to: if a cookie is present for a different user (same `tid` + `oid` required), it
is refused with `signed-out`, so the last user's leftover tab on a shared device cannot
swap the next user's session for its own.

Next's `basePath` is not supported: the gate matches and redirects on the path
from the site root. None of the Powerhouse apps set it.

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

Entra sends its reply to `redirectUri`, which defaults to this site's origin +
`/auth/login` (change the path with `loginPath`). It must be the page that calls
`completeSignIn`, since that is what redeems the reply, and it must be registered on the
app registration as an SPA redirect URI exactly, for each host the app is served on. After
sign-out Entra returns to the origin (`postLogoutRedirectUri`), so register that too.

`completeSignIn` marks the tab signed in and `signOut` clears the mark, so all that
is left is `useSessionRefresh` from `./react` in the layout to keep the cookie fresh
(it does nothing, and never loads MSAL, in a tab nobody signed in):

```ts
"use client";
import { useSessionRefresh } from "@powerhouse-ict/entra-gate/react";
useSessionRefresh(async () => (await import("@/lib/msal")).session);
```

If you pass `signedInFlag` to `createMsalSession`, pass the same value as `{ flag }` here.

### Sign-out: wait to be asked (in the app)

`signOut` clears the cookie and signs out of Microsoft, then Entra returns to the
origin. If that page is gated, the gate sends the person to the sign-in page, and
a page that calls `completeSignIn` straight away bounces them back to Microsoft.
Have the app note the sign-out (for example a sessionStorage key set just before
`signOut`) and show a "Sign in" button instead of calling `completeSignIn` while
the note is there. Clear the note when the button is clicked.

### Development mode comes from `NODE_ENV` only

The gate may be off only when `NODE_ENV=development` and nothing is configured.
An app whose local container runs `next start` (so `NODE_ENV=production`) and keeps
its own environment name elsewhere maps it in, on the server, through `settings`:

```ts
import { readSettings } from "@powerhouse-ict/entra-gate";
const settings = () =>
  readSettings({ ...process.env, NODE_ENV: process.env.APP_ENV === "development" ? "development" : process.env.NODE_ENV });
// createGate({ cookieName, settings }) and createSessionRoute({ cookieName, settings })
```

Never set that variable in a deployed environment: it is what lets an unconfigured
gate open.

## Behaviour

| Request | API path (`/api/*`) | Page |
|---------|--------------------|------|
| Public path, trusted IP, valid token | through | through |
| No or invalid token | `401` JSON | `302` to `/auth/login?returnTo=…` |
| Valid token, not in an allowed group | `403` JSON | `302` with `reason=not-in-group` |
| Valid token, group claim left out (over 200 groups) | `403` JSON | `302` with `reason=groups-overage` |
| Production, nothing configured | `401` JSON | `302` with `reason=sign-in-unavailable` |

A Bearer token wins over the cookie. The session route refuses cross-site posts
and stores only a token that would pass the gate. A token too big for a cookie
(about 4 KB, usually from many groups) is refused with `413` and
`reason=token-too-large`, rather than set and silently dropped by the browser.
Page redirects are `302`. The gate only redirects page loads (API paths get JSON
`401`/`403`), so the method change a `302` allows does not arise; an app moving
from a gate that used `307` sees no difference for GET.

## Develop

```sh
npm ci && npm run typecheck && npm test && npm run build && npm run check:ids
```

`dist/` is committed, so a tag is always buildable. To release, merge to `main`,
tag `vX.Y.Z`, then attach the packed tarball (built from that tag) to a GitHub
Release, which is what consumers install:

```sh
npm pack   # powerhouse-ict-entra-gate-X.Y.Z.tgz
gh release create vX.Y.Z powerhouse-ict-entra-gate-X.Y.Z.tgz --title vX.Y.Z --notes "…"
```

CI fails if `dist/` does not match the source. `check:ids` fails if a real GUID or IP range
appears in `dist/` or this README.
