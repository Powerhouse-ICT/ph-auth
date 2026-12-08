/**
 * Next.js glue, written against the web-standard Request and Response so it
 * has no dependency on `next` itself. Works in `proxy.ts` (Next 16, Node
 * runtime: the IP check needs node:net) and in route handlers.
 */
import { type PublicPaths } from "../core/paths.js";
import { type AccessDecision, type TokenVerifier } from "../server/gate.js";
import { type GateSettings } from "../server/settings.js";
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
export declare function createGate(options: GateOptions): (request: Request) => Promise<Response | undefined>;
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
export declare function createSessionRoute(options: SessionRouteOptions): {
    POST: (request: Request) => Promise<Response>;
    DELETE: (request: Request) => Response;
};
