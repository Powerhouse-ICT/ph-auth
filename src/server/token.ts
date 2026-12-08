import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";

import type { EntraSettings } from "./settings.js";

export type IdTokenClaims = JWTPayload & {
  tid?: string;
  oid?: string;
  name?: string;
  preferred_username?: string;
  groups?: string[];
  /** Present instead of `groups` when the user is in more groups than fit (Entra's overage marker). */
  _claim_names?: { groups?: string };
};

export type Verified =
  | { ok: true; claims: IdTokenClaims }
  | { ok: false; reason: "invalid" | "not-in-group" | "groups-overage" };

/** A real ID token is a few KB; anything far bigger is not one. */
const MAX_TOKEN_LENGTH = 16 * 1024;

// One key set per tenant for the life of the server. jose caches the fetched
// keys and refetches only for a key id it has not seen, which is how Entra's
// key rollover is picked up.
const keySets = new Map<string, JWTVerifyGetKey>();

function tenantKeys(tenantId: string): JWTVerifyGetKey {
  let keys = keySets.get(tenantId);
  if (!keys) {
    keys = createRemoteJWKSet(
      new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`),
    );
    keySets.set(tenantId, keys);
  }
  return keys;
}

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
export async function verifyIdToken(
  token: string | undefined,
  entra: EntraSettings,
  allowedGroups: readonly string[] = [],
  keys: JWTVerifyGetKey = tenantKeys(entra.tenantId),
): Promise<Verified> {
  if (!token || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "invalid" };
  }

  let claims: IdTokenClaims;
  try {
    ({ payload: claims } = await jwtVerify<IdTokenClaims>(token, keys, {
      issuer: `https://login.microsoftonline.com/${entra.tenantId}/v2.0`,
      audience: entra.clientId,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "tid", "oid"],
    }));
  } catch {
    return { ok: false, reason: "invalid" };
  }

  if (claims.tid?.toLowerCase() !== entra.tenantId.toLowerCase() || !claims.oid) {
    return { ok: false, reason: "invalid" };
  }

  // An app registration issuing v2 access tokens gives them this same issuer
  // and audience. Only an ID token is a sign-in: refuse anything carrying
  // access-token-only claims (a client-credentials token, a delegated API token).
  if (looksLikeAccessToken(claims)) {
    return { ok: false, reason: "invalid" };
  }

  if (allowedGroups.length > 0) {
    // Over Entra's limit (200 in a JWT) the claim is left out and only a marker
    // is sent. That is not "not a member": say so, so an operator can tell them
    // apart (fix: emit only groups assigned to the app, or use app roles).
    if (!Array.isArray(claims.groups) && claims._claim_names?.groups) {
      return { ok: false, reason: "groups-overage" };
    }
    const groups = new Set(
      (Array.isArray(claims.groups) ? claims.groups : [])
        .filter((g): g is string => typeof g === "string")
        .map((g) => g.toLowerCase()),
    );
    if (!allowedGroups.some((group) => groups.has(group.toLowerCase()))) {
      return { ok: false, reason: "not-in-group" };
    }
  }

  return { ok: true, claims };
}

/** Claims Entra puts in access tokens and never in ID tokens. */
const ACCESS_TOKEN_CLAIMS = ["scp", "azp", "azpacr", "appid", "appidacr"] as const;

function looksLikeAccessToken(claims: IdTokenClaims): boolean {
  if (ACCESS_TOKEN_CLAIMS.some((claim) => claim in claims)) return true;
  return claims.idtyp === "app";
}

/** The token from `Authorization: Bearer <token>`, if that is what was sent. */
export function bearerToken(headers: Headers): string | undefined {
  return headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
}
