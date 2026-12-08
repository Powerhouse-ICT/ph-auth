import { type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { EntraSettings } from "./settings.js";
export type IdTokenClaims = JWTPayload & {
    tid?: string;
    oid?: string;
    name?: string;
    preferred_username?: string;
    groups?: string[];
    /** Present instead of `groups` when the user is in more groups than fit (Entra's overage marker). */
    _claim_names?: {
        groups?: string;
    };
};
export type Verified = {
    ok: true;
    claims: IdTokenClaims;
} | {
    ok: false;
    reason: "invalid" | "not-in-group" | "groups-overage";
};
/**
 * Checks an Entra ID token the browser got from MSAL: Entra's RS256 signature,
 * issued by OUR tenant (issuer pinned), for THIS app (audience pinned, so a
 * token minted for another app in the tenant cannot be replayed here), and in
 * date. The tenant and object ids are then checked as well, and an access
 * token (same issuer and audience under v2) is refused: only an ID token signs in.
 *
 * With `allowedGroups` set, the token must carry one of them in its `groups`
 * claim (the app registration must emit security groups). Group ids are
 * compared without regard to case.
 *
 * Never throws: a bad token is just not a pass.
 */
export declare function verifyIdToken(token: string | undefined, entra: EntraSettings, allowedGroups?: readonly string[], keys?: JWTVerifyGetKey): Promise<Verified>;
/** The token from `Authorization: Bearer <token>`, if that is what was sent. */
export declare function bearerToken(headers: Headers): string | undefined;
