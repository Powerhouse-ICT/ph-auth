import { beforeAll, describe, expect, it } from "vitest";

import { bearerToken, verifyIdToken } from "../src/server/token.js";
import {
  CLIENT,
  ENTRA,
  GROUP,
  headers,
  makeKeys,
  OTHER_CLIENT,
  OTHER_TENANT,
  TENANT,
  unsignedToken,
  type Keys,
} from "./helpers.js";

let keys: Keys;
beforeAll(async () => {
  keys = await makeKeys();
});

describe("verifyIdToken", () => {
  it("passes a good token and returns its claims", async () => {
    const v = await verifyIdToken(await keys.sign(), ENTRA, [], keys.jwks);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.claims.oid).toBe("user-1");
  });

  it("refuses a token for another app in the tenant (audience pinned)", async () => {
    const token = await keys.sign({}, { audience: OTHER_CLIENT });
    expect(await verifyIdToken(token, ENTRA, [], keys.jwks)).toEqual({ ok: false, reason: "invalid" });
  });

  it("refuses a token from another tenant (issuer pinned)", async () => {
    const token = await keys.sign({ tid: OTHER_TENANT }, { issuer: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0` });
    expect((await verifyIdToken(token, ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it("refuses a right issuer with the wrong tid claim", async () => {
    const token = await keys.sign({ tid: OTHER_TENANT });
    expect((await verifyIdToken(token, ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it("refuses an expired token", async () => {
    const token = await keys.sign({}, { expiresIn: Math.floor(Date.now() / 1000) - 60 });
    expect((await verifyIdToken(token, ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it("refuses a token signed by a key Entra did not publish", async () => {
    expect((await verifyIdToken(await keys.signWithStranger(), ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it('refuses alg "none"', async () => {
    expect((await verifyIdToken(unsignedToken(), ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it("refuses missing oid, tid or exp", async () => {
    for (const omit of ["oid", "tid", "exp"]) {
      const token = await keys.sign({}, { omit: [omit] });
      expect((await verifyIdToken(token, ENTRA, [], keys.jwks)).ok, omit).toBe(false);
    }
  });

  it("refuses a tampered payload", async () => {
    const [h, p, s] = (await keys.sign()).split(".");
    const claims = JSON.parse(Buffer.from(p!, "base64url").toString());
    claims.oid = "someone-else";
    const forged = `${h}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${s}`;
    expect((await verifyIdToken(forged, ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it("refuses nothing, junk and an oversized token without throwing", async () => {
    expect((await verifyIdToken(undefined, ENTRA, [], keys.jwks)).ok).toBe(false);
    expect((await verifyIdToken("a.b.c", ENTRA, [], keys.jwks)).ok).toBe(false);
    expect((await verifyIdToken("x".repeat(20_000), ENTRA, [], keys.jwks)).ok).toBe(false);
  });

  it("enforces groups when they are set", async () => {
    const inGroup = await keys.sign({ groups: [GROUP] });
    const outOfGroup = await keys.sign({ groups: ["other"] });
    const noClaim = await keys.sign();
    expect((await verifyIdToken(inGroup, ENTRA, [GROUP], keys.jwks)).ok).toBe(true);
    expect(await verifyIdToken(outOfGroup, ENTRA, [GROUP], keys.jwks)).toEqual({ ok: false, reason: "not-in-group" });
    expect(await verifyIdToken(noClaim, ENTRA, [GROUP], keys.jwks)).toEqual({ ok: false, reason: "not-in-group" });
  });

  it("compares group ids without regard to case", async () => {
    const upper = await keys.sign({ groups: [GROUP.toUpperCase()] });
    expect((await verifyIdToken(upper, ENTRA, [GROUP], keys.jwks)).ok).toBe(true);
    const lower = await keys.sign({ groups: [GROUP] });
    expect((await verifyIdToken(lower, ENTRA, [GROUP.toUpperCase()], keys.jwks)).ok).toBe(true);
  });

  it("reports group overage apart from not-in-group", async () => {
    const overage = await keys.sign({
      _claim_names: { groups: "src1" },
      _claim_sources: { src1: { endpoint: "https://graph.microsoft.com/v1.0/users/x/getMemberObjects" } },
    });
    expect(await verifyIdToken(overage, ENTRA, [GROUP], keys.jwks)).toEqual({ ok: false, reason: "groups-overage" });
    // With no group check configured, an overage token is fine.
    expect((await verifyIdToken(overage, ENTRA, [], keys.jwks)).ok).toBe(true);
  });

  it("refuses an access token for this app (same issuer and audience under v2)", async () => {
    for (const claims of [
      { scp: "user.read" },
      { azp: CLIENT },
      { azpacr: "1" },
      { appid: CLIENT },
      { idtyp: "app", roles: ["Task.Read"] },
    ]) {
      const v = await verifyIdToken(await keys.sign(claims), ENTRA, [], keys.jwks);
      expect(v, JSON.stringify(claims)).toEqual({ ok: false, reason: "invalid" });
    }
    // App roles alone are fine: Entra puts them in ID tokens too.
    expect((await verifyIdToken(await keys.sign({ roles: ["Reader"] }), ENTRA, [], keys.jwks)).ok).toBe(true);
  });

  it("uses the configured ids, not the token's", () => {
    expect(TENANT).not.toBe(OTHER_TENANT);
    expect(CLIENT).not.toBe(OTHER_CLIENT);
  });
});

describe("bearerToken", () => {
  it("reads Bearer, case-insensitively", () => {
    expect(bearerToken(headers({ authorization: "Bearer abc.def.ghi" }))).toBe("abc.def.ghi");
    expect(bearerToken(headers({ authorization: "bearer abc" }))).toBe("abc");
  });

  it("ignores other schemes and junk", () => {
    expect(bearerToken(headers({ authorization: "Basic abc" }))).toBeUndefined();
    expect(bearerToken(headers({ authorization: "Bearer a b" }))).toBeUndefined();
    expect(bearerToken(headers())).toBeUndefined();
  });
});
