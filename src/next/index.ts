/**
 * Next.js glue, written against the web-standard Request and Response so it
 * has no dependency on `next` itself. Works in `proxy.ts` (Next 16, Node
 * runtime: the IP check needs node:net) and in route handlers.
 */
import { DEFAULT_AUTH_PREFIX, publicPathMatcher, safeReturnPath, type PublicPaths } from "../core/paths.js";
import {
  assertCookieName,
  clearedCookie,
  JWT_SHAPE,
  readCookie,
  sessionCookie,
} from "../server/cookies.js";
import { decideAccess, type AccessDecision, type TokenVerifier } from "../server/gate.js";
import { canSignIn, readSettings, type GateSettings } from "../server/settings.js";
import { verifyIdToken } from "../server/token.js";

const NO_STORE = { "cache-control": "no-store" };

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
  /** Only these paths are gated; default every path. takeover gates "/admin" alone, for instance. */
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
    if (options.protect && !options.protect(pathname)) return undefined;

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

    const login = new URL(loginPath, url);
    login.searchParams.set("returnTo", safeReturnPath(`${pathname}${url.search}`, authPrefix));
    if (decision.reason !== "sign-in-required") login.searchParams.set("reason", decision.reason);
    return new Response(null, { status: 302, headers: { ...NO_STORE, location: login.toString() } });
  };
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
 * lasts; DELETE clears it.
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

  function crossSite(request: Request, url: URL): boolean {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return true;
    return request.headers.get("sec-fetch-site") === "cross-site";
  }

  async function POST(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (crossSite(request, url)) return json({ error: "Cross-site request refused." }, 403);

    const current = settings();
    if (!canSignIn(current)) return json({ error: "Sign-in is not configured." }, 503);

    const body = (await request.json().catch(() => null)) as { idToken?: unknown } | null;
    const idToken = body?.idToken;
    if (typeof idToken !== "string" || !JWT_SHAPE.test(idToken)) {
      return json({ error: "Expected { idToken }." }, 400);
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
      sessionCookie(options.cookieName, idToken, expiresIn, url.protocol === "https:"),
    );
    return response;
  }

  function DELETE(request: Request): Response {
    const url = new URL(request.url);
    if (crossSite(request, url)) return json({ error: "Cross-site request refused." }, 403);
    const response = new Response(null, { status: 204, headers: NO_STORE });
    response.headers.append("set-cookie", clearedCookie(options.cookieName, url.protocol === "https:"));
    return response;
  }

  return { POST, DELETE };
}
