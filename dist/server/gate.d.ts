import { type EntraSettings, type GateSettings } from "./settings.js";
import { type IdTokenClaims, type Verified } from "./token.js";
export type AccessReason = "gate-off" | "public" | "trusted-network" | "signed-in" | "sign-in-required" | "sign-in-unavailable" | "not-in-group" | "groups-overage";
export type AccessDecision = {
    allow: boolean;
    reason: AccessReason;
    /** The verified claims, when the reason is "signed-in". */
    claims?: IdTokenClaims;
};
export type TokenVerifier = (token: string, entra: EntraSettings, allowedGroups: readonly string[]) => Promise<Verified>;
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
export declare function decideAccess(request: AccessRequest, settings: GateSettings, options?: {
    isPublic?: (pathname: string) => boolean;
    verify?: TokenVerifier;
}): Promise<AccessDecision>;
