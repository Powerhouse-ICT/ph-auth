import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";

import type { EntraSettings } from "../src/server/settings.js";

// Placeholder ids only: the package is public (see scripts/check-no-ids.sh).
export const TENANT = "00000000-0000-0000-0000-000000000001";
export const CLIENT = "00000000-0000-0000-0000-000000000002";
export const OTHER_TENANT = "00000000-0000-0000-0000-000000000003";
export const OTHER_CLIENT = "00000000-0000-0000-0000-000000000004";
export const GROUP = "00000000-0000-0000-0000-000000000010";

export const ENTRA: EntraSettings = { tenantId: TENANT, clientId: CLIENT };

export type Keys = {
  jwks: JWTVerifyGetKey;
  sign: (claims?: Record<string, unknown>, opts?: SignOpts) => Promise<string>;
  /** A second key pair the JWKS does not know about. */
  signWithStranger: (claims?: Record<string, unknown>) => Promise<string>;
};

type SignOpts = { issuer?: string; audience?: string; expiresIn?: string | number; omit?: string[] };

export async function makeKeys(): Promise<Keys> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const stranger = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const jwks = createLocalJWKSet({ keys: [jwk] });

  async function build(key: CryptoKey, kid: string, claims: Record<string, unknown>, opts: SignOpts) {
    const body: Record<string, unknown> = { tid: TENANT, oid: "user-1", name: "Test User", ...claims };
    for (const k of opts.omit ?? []) delete body[k];
    let jwt = new SignJWT(body)
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuer(opts.issuer ?? `https://login.microsoftonline.com/${TENANT}/v2.0`)
      .setAudience(opts.audience ?? CLIENT);
    if (!(opts.omit ?? []).includes("iat")) jwt = jwt.setIssuedAt();
    if (!(opts.omit ?? []).includes("exp")) jwt = jwt.setExpirationTime(opts.expiresIn ?? "1h");
    return jwt.sign(key);
  }

  return {
    jwks,
    sign: (claims = {}, opts = {}) => build(privateKey, "k1", claims, opts),
    signWithStranger: (claims = {}) => build(stranger.privateKey, "k1", claims, {}),
  };
}

/** An unsigned token ("alg":"none") with otherwise perfect claims. */
export function unsignedToken(): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${enc({ alg: "none", typ: "JWT" })}.${enc({
    iss: `https://login.microsoftonline.com/${TENANT}/v2.0`,
    aud: CLIENT,
    tid: TENANT,
    oid: "user-1",
    iat: now,
    exp: now + 3600,
  })}.`;
}

export function headers(init: Record<string, string> = {}): Headers {
  return new Headers(init);
}
