import { createRemoteJWKSet, jwtVerify, } from "jose";
/** A real ID token is a few KB; anything far bigger is not one. */
const MAX_TOKEN_LENGTH = 16 * 1024;
// One key set per tenant for the life of the server. jose caches the fetched
// keys and refetches only for a key id it has not seen, which is how Entra's
// key rollover is picked up.
const keySets = new Map();
function tenantKeys(tenantId) {
    let keys = keySets.get(tenantId);
    if (!keys) {
        keys = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));
        keySets.set(tenantId, keys);
    }
    return keys;
}
/**
 * Checks an Entra ID token the browser got from MSAL: Entra's RS256 signature,
 * issued by OUR tenant (issuer pinned), for THIS app (audience pinned, so a
 * token minted for another app in the tenant cannot be replayed here), and in
 * date. The tenant and object ids are then checked as well.
 *
 * With `allowedGroups` set, the token must carry one of them in its `groups`
 * claim (the app registration must emit security groups).
 *
 * Never throws: a bad token is just not a pass.
 */
export async function verifyIdToken(token, entra, allowedGroups = [], keys = tenantKeys(entra.tenantId)) {
    if (!token || token.length > MAX_TOKEN_LENGTH) {
        return { ok: false, reason: "invalid" };
    }
    let claims;
    try {
        ({ payload: claims } = await jwtVerify(token, keys, {
            issuer: `https://login.microsoftonline.com/${entra.tenantId}/v2.0`,
            audience: entra.clientId,
            algorithms: ["RS256"],
            requiredClaims: ["exp", "iat", "tid", "oid"],
        }));
    }
    catch {
        return { ok: false, reason: "invalid" };
    }
    if (claims.tid?.toLowerCase() !== entra.tenantId.toLowerCase() || !claims.oid) {
        return { ok: false, reason: "invalid" };
    }
    if (allowedGroups.length > 0) {
        const groups = Array.isArray(claims.groups) ? claims.groups : [];
        if (!allowedGroups.some((group) => groups.includes(group))) {
            return { ok: false, reason: "not-in-group" };
        }
    }
    return { ok: true, claims };
}
/** The token from `Authorization: Bearer <token>`, if that is what was sent. */
export function bearerToken(headers) {
    return headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
}
