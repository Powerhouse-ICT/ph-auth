import { isTrustedIp } from "./ip.js";
import { isGateEnforced, type EntraSettings, type GateSettings } from "./settings.js";
import { bearerToken, verifyIdToken, type IdTokenClaims, type Verified } from "./token.js";

export type AccessReason =
  | "gate-off"
  | "public"
  | "trusted-network"
  | "signed-in"
  | "sign-in-required"
  | "sign-in-unavailable"
  | "not-in-group"
  | "groups-overage";

export type AccessDecision = {
  allow: boolean;
  reason: AccessReason;
  /** The verified claims, when the reason is "signed-in". */
  claims?: IdTokenClaims;
};

export type TokenVerifier = (
  token: string,
  entra: EntraSettings,
  allowedGroups: readonly string[],
) => Promise<Verified>;

export type AccessRequest = {
  pathname: string;
  headers: Headers;
  cookieToken: string | undefined;
};

/**
 * Who may see a page or call an API route.
 *
 * 1. Gate off (development with nothing configured): everyone.
 * 2. A public path: everyone.
 * 3. From the trusted network (address in the allow list, read only from a
 *    trusted proxy's `x-real-ip`): everyone. It costs nothing, so it goes first.
 * 4. Otherwise a valid Entra ID token for this app: as `Authorization: Bearer`,
 *    or from the session cookie. A bearer token wins over the cookie.
 *
 * Fails closed: anything not allowed above is refused.
 */
export async function decideAccess(
  request: AccessRequest,
  settings: GateSettings,
  options: {
    isPublic?: (pathname: string) => boolean;
    verify?: TokenVerifier;
  } = {},
): Promise<AccessDecision> {
  if (!isGateEnforced(settings)) return { allow: true, reason: "gate-off" };

  if (options.isPublic?.(request.pathname)) return { allow: true, reason: "public" };

  if (settings.trustProxyHeaders) {
    const ip = request.headers.get("x-real-ip")?.trim() || undefined;
    if (isTrustedIp(ip, settings.ranges)) {
      return { allow: true, reason: "trusted-network" };
    }
  }

  if (!settings.entra) return { allow: false, reason: "sign-in-unavailable" };

  const token = bearerToken(request.headers) ?? request.cookieToken;
  if (token) {
    const verify = options.verify ?? verifyIdToken;
    const verified = await verify(token, settings.entra, settings.allowedGroups);
    if (verified.ok) return { allow: true, reason: "signed-in", claims: verified.claims };
    if (verified.reason !== "invalid") return { allow: false, reason: verified.reason };
  }

  return { allow: false, reason: "sign-in-required" };
}
