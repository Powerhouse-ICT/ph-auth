/**
 * Next.js glue, written against the web-standard Request and Response so it
 * has no dependency on `next` itself. Works in `proxy.ts` (Next 16, Node
 * runtime: the IP check needs node:net) and in route handlers.
 */
import { decodedPath, DEFAULT_AUTH_PREFIX, publicPathMatcher, safeReturnPath, type PublicPaths } from "../core/paths.js";
import {
  assertCookieName,
  clearedCookie,
  JWT_SHAPE,
  readCookie,
  sessionCookie,
} from "../server/cookies.js";
import { decideAccess, type AccessDecision, type TokenVerifier } from "../server/gate.js";
import { canSignIn, readSettings, type GateSettings } from "../server/settings.js";
import { verifyIdToken, type IdTokenClaims } from "../server/token.js";
import { decodeJwt } from "jose";

// Same tenant and user. The cookie is only decoded, not verified: it is compared
// with a token that was just verified, and an unreadable one counts as different.
function sameIdentity(cookieToken: string, claims: IdTokenClaims): boolean {
  try {
    const held = decodeJwt(cookieToken) as IdTokenClaims;
    return (
      typeof held.tid === "string" &&
      typeof held.oid === "string" &&
      held.tid.toLowerCase() === (claims.tid ?? "").toLowerCase() &&
      held.oid.toLowerCase() === (claims.oid ?? "").toLowerCase()
    );
  } catch {
    return false;
  }
}

const NO_STORE = { "cache-control": "no-store" };

// How long a sign-out keeps other tabs' background refresh from reviving the
// session. Far longer than a refresh tick, so every open tab sees it.
const SIGNED_OUT_SECONDS = 24 * 60 * 60;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...NO_STORE, "content-type": "application/json" },
  });
}

export type GateOptions = {
  /** The session cookie's name, e.g. "foh_id_token". Keep an app's existing name when migrating. */
  cookieName: string;
  /** The sign-in page. Default "/auth/login". It must sit under `publicPaths.authPrefix`. */
  loginPath?: string;
  /** Paths that skip the gate, on top of the sign-in flow. */
  publicPaths?: PublicPaths;
  /**
   * Only these paths are gated; default every path. takeover gates "/admin" alone, for instance.
   * It is asked about both the raw and the percent-decoded path, and a yes to either gates the
   * request, so `/%61dmin` cannot slip past a check for "/admin".
   */
  protect?: (pathname: string) => boolean;
  /** Requests answered with JSON 401/403 rather than a redirect. Default: under "/api/". */
  isApi?: (pathname: string) => boolean;
  /** Shown in the 403 message, e.g. "FOH". */
  appName?: string;
  /** For tests. */
  settings?: () => GateSettings;
  verify?: TokenVerifier;
  /** Called on every refusal, e.g. to log `decision.reason`. Never given a token. */
  onDeny?: (decision: AccessDecision, pathname: string) => void;
};

/**
 * Builds the gate for `proxy.ts`. It answers a refusal itself (JSON 401/403 for
 * an API path, a redirect to the sign-in page with `returnTo` for a page) and
 * returns undefined to let the request through:
 *
 *   const gate = createGate({ cookieName: "foh_id_token", publicPaths: { exact: ["/api/health"] } });
 *   export async function proxy(request: NextRequest) {
 *     return (await gate(request)) ?? NextResponse.next();
 *   }
 */
export function createGate(options: GateOptions) {
  assertCookieName(options.cookieName);
  const authPrefix = options.publicPaths?.authPrefix ?? DEFAULT_AUTH_PREFIX;
  const loginPath = options.loginPath ?? `${authPrefix}login`;
  if (!loginPath.startsWith(authPrefix)) {
    throw new Error("entra-gate: loginPath must sit under the auth prefix, or the sign-in page would be gated");
  }
  const isPublic = publicPathMatcher(options.publicPaths);
  const isApi = options.isApi ?? ((pathname: string) => pathname === "/api" || pathname.startsWith("/api/"));
  const settings = options.settings ?? (() => readSettings());
  const appName = options.appName ?? "this app";

  return async function gate(request: Request): Promise<Response | undefined> {
    const url = new URL(request.url);
    const { pathname } = url;
    if (options.protect && !isProtected(options.protect, pathname)) return undefined;

    const decision = await decideAccess(
      {
        pathname,
        headers: request.headers,
        cookieToken: readCookie(request.headers.get("cookie"), options.cookieName),
      },
      settings(),
      { isPublic, verify: options.verify ?? verifyIdToken },
    );
    if (decision.allow) return undefined;
    options.onDeny?.(decision, pathname);

    if (isApi(pathname)) {
      if (decision.reason === "not-in-group" || decision.reason === "groups-overage") {
        return json({ error: groupRefusal(decision.reason, appName), reason: decision.reason }, 403);
      }
      return json({ error: "Sign in to use this API.", reason: decision.reason }, 401);
    }

    // A relative Location: behind a TLS proxy `request.url` carries the server's
    // bind address (http://localhost:3000), not the public host.
    const query = new URLSearchParams({ returnTo: safeReturnPath(`${pathname}${url.search}`, authPrefix) });
    if (decision.reason !== "sign-in-required") query.set("reason", decision.reason);
    // Absolute: Next's proxy adapter parses Location with no base, so a relative
    // one throws. Next turns a same-origin absolute redirect back into a relative
    // one before it reaches the browser, so a TLS proxy's public host is kept.
    const location = new URL(`${loginPath}?${query}`, request.url).toString();
    return new Response(null, { status: 302, headers: { ...NO_STORE, location } });
  };
}

/** Gated if the app's test says so for the raw path or the decoded one; undecodable paths are gated. */
function isProtected(protect: (pathname: string) => boolean, pathname: string): boolean {
  if (protect(pathname)) return true;
  const decoded = decodedPath(pathname);
  return decoded === undefined || protect(decoded);
}

/** Name plus value a browser reliably keeps (RFC 6265 asks for at least 4096 bytes per cookie). */
const MAX_COOKIE_BYTES = 4000;

function groupRefusal(reason: "not-in-group" | "groups-overage", appName: string): string {
  return reason === "groups-overage"
    ? `Your account is in too many groups for ${appName} to check. Ask IT to send only the groups assigned to the app.`
    : `Your account is not in a group that may use ${appName}.`;
}

export type SessionRouteOptions = {
  cookieName: string;
  appName?: string;
  settings?: () => GateSettings;
  verify?: TokenVerifier;
};

/**
 * The `/auth/session` route: POST `{ idToken }` checks the token exactly as
 * the gate does and stores it in the HttpOnly cookie for as long as the token
 * lasts; DELETE clears it and leaves a `<cookieName>_signed_out` marker. POST
 * `{ idToken, refresh: true }` (the background refresh) is refused with 401
 * `signed-out` while that marker is there; a plain POST (a real sign-in) clears it.
 *
 *   export const { POST, DELETE } = createSessionRoute({ cookieName: "foh_id_token" });
 *
 * It is public (the sign-in page calls it before there is a cookie) and grants
 * nothing the caller does not already hold: the token is the credential. A
 * cross-site POST is refused, so another site cannot plant its own sign-in.
 */
export function createSessionRoute(options: SessionRouteOptions) {
  assertCookieName(options.cookieName);
  const settings = options.settings ?? (() => readSettings());
  const appName = options.appName ?? "this app";
  const signedOutName = `${options.cookieName}_signed_out`;

  // Same-site is judged from the browser's own headers, never `request.url`:
  // behind a TLS proxy that holds the server's bind address, not the public host.
  function crossSite(request: Request, url: URL): boolean {
    if (request.headers.get("sec-fetch-site") === "cross-site") return true;
    const origin = request.headers.get("origin");
    if (!origin) return false;
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      return true;
    }
    return host !== (request.headers.get("host") ?? url.host);
  }

  // Secure when the browser is on https (its Origin says so) or the server is.
  function isHttps(request: Request, url: URL): boolean {
    return url.protocol === "https:" || (request.headers.get("origin") ?? "").startsWith("https://");
  }

  async function POST(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (crossSite(request, url)) return json({ error: "Cross-site request refused." }, 403);

    const current = settings();
    if (!canSignIn(current)) return json({ error: "Sign-in is not configured." }, 503);

    const body = (await request.json().catch(() => null)) as { idToken?: unknown; refresh?: unknown } | null;
    const idToken = body?.idToken;
    if (typeof idToken !== "string" || !JWT_SHAPE.test(idToken)) {
      return json({ error: "Expected { idToken }." }, 400);
    }

    // Sign-out leaves a marker, so another tab's background refresh cannot put
    // the session back. A cookie that merely lapsed (a sleeping laptop) has no
    // marker and is renewed as before. Only an explicit sign-in clears it.
    const refresh = body?.refresh === true;
    if (refresh && readCookie(request.headers.get("cookie"), signedOutName)) {
      return json({ error: "Signed out.", reason: "signed-out" }, 401);
    }

    const verify = options.verify ?? verifyIdToken;
    const verified = await verify(idToken, current.entra, current.allowedGroups);
    if (!verified.ok) {
      const reason = verified.reason;
      const forbidden = reason !== "invalid";
      return json(
        {
          error: reason !== "invalid"
            ? groupRefusal(reason, appName)
            : "That sign-in could not be verified.",
          reason: verified.reason,
        },
        forbidden ? 403 : 401,
      );
    }

    // A refresh renews the session it belongs to, never someone else's: on a shared
    // device the last user's leftover tab must not swap the next user's cookie for
    // its own account. No cookie at all (it lapsed) is still renewed.
    if (refresh) {
      const existing = readCookie(request.headers.get("cookie"), options.cookieName);
      if (existing && !sameIdentity(existing, verified.claims)) {
        return json({ error: "Signed out.", reason: "signed-out" }, 401);
      }
    }

    const expiresIn = Math.max(0, (verified.claims.exp ?? 0) - Math.floor(Date.now() / 1000));
    // Browsers silently drop a cookie over ~4 KB, which would loop sign-in
    // forever. Refuse it plainly instead (usually a token carrying many groups).
    if (options.cookieName.length + 1 + idToken.length > MAX_COOKIE_BYTES) {
      return json(
        { error: "Your sign-in token is too large to keep (often too many groups in it).", reason: "token-too-large" },
        413,
      );
    }
    const response = json({ ok: true, expiresIn }, 200);
    response.headers.append(
      "set-cookie",
      sessionCookie(options.cookieName, idToken, expiresIn, isHttps(request, url)),
    );
    if (!refresh) response.headers.append("set-cookie", clearedCookie(signedOutName, isHttps(request, url)));
    return response;
  }

  function DELETE(request: Request): Response {
    const url = new URL(request.url);
    if (crossSite(request, url)) return json({ error: "Cross-site request refused." }, 403);
    const response = new Response(null, { status: 204, headers: NO_STORE });
    response.headers.append("set-cookie", clearedCookie(options.cookieName, isHttps(request, url)));
    response.headers.append(
      "set-cookie",
      sessionCookie(signedOutName, "1", SIGNED_OUT_SECONDS, isHttps(request, url)),
    );
    return response;
  }

  return { POST, DELETE };
}
