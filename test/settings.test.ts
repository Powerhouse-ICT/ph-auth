import { describe, expect, it } from "vitest";

import { canSignIn, isGateEnforced, readSettings } from "../src/server/settings.js";
import { CLIENT, TENANT } from "./helpers.js";

const IDS = { NEXT_PUBLIC_MSAL_TENANT_ID: TENANT, NEXT_PUBLIC_MSAL_CLIENT_ID: CLIENT };

describe("fail closed", () => {
  it("enforces in production and test with nothing configured", () => {
    for (const NODE_ENV of ["production", "test", undefined]) {
      const s = readSettings({ NODE_ENV });
      expect(isGateEnforced(s), String(NODE_ENV)).toBe(true);
      expect(canSignIn(s)).toBe(false);
    }
  });

  it("stays out of the way in development until something is configured", () => {
    expect(isGateEnforced(readSettings({ NODE_ENV: "development" }))).toBe(false);
    expect(isGateEnforced(readSettings({ NODE_ENV: "development", ...IDS }))).toBe(true);
    expect(isGateEnforced(readSettings({ NODE_ENV: "development", AUTH_TRUSTED_IP_RANGES: "192.0.2.0/24" }))).toBe(true);
  });
});

const G1 = "00000000-0000-0000-0000-0000000000a1";
const G2 = "00000000-0000-0000-0000-0000000000a2";
const G3 = "00000000-0000-0000-0000-0000000000a3";

describe("readSettings", () => {
  it("reads both ids, groups and ranges", () => {
    const s = readSettings({
      ...IDS,
      AUTH_ALLOWED_GROUP_IDS: ` ${G1.toUpperCase()}, ${G2} ${G3} `,
      AUTH_TRUSTED_IP_RANGES: "192.0.2.0/24",
      VERCEL: "1",
    });
    expect(s.entra).toEqual({ tenantId: TENANT, clientId: CLIENT });
    expect(s.allowedGroups).toEqual([G1, G2, G3]);
    expect(s.ranges.size).toBe(1);
    expect(s.trustProxyHeaders).toBe(true);
    expect(s.problems).toEqual([]);
  });

  it("reports group ids that are not GUIDs, without echoing them", () => {
    const s = readSettings({ ...IDS, AUTH_ALLOWED_GROUP_IDS: "Staff, finance-team" });
    expect(s.problems.join(" ")).toMatch(/AUTH_ALLOWED_GROUP_IDS has 2 entries that are not GUIDs/);
    expect(s.problems.join(" ")).not.toMatch(/Staff|finance/);
  });

  it("treats a half-set or malformed app as not configured, and says why without echoing values", () => {
    const half = readSettings({ NEXT_PUBLIC_MSAL_TENANT_ID: TENANT });
    expect(half.entra).toBeUndefined();
    expect(half.problems.join()).toMatch(/only one/);

    const bad = readSettings({ NEXT_PUBLIC_MSAL_TENANT_ID: "contoso.onmicrosoft.com/../x", NEXT_PUBLIC_MSAL_CLIENT_ID: CLIENT });
    expect(bad.entra).toBeUndefined();
    expect(bad.problems.join()).not.toContain("contoso");
  });

  it("flags ranges that cannot apply off Vercel", () => {
    const s = readSettings({ AUTH_TRUSTED_IP_RANGES: "192.0.2.0/24" });
    expect(s.trustProxyHeaders).toBe(false);
    expect(s.problems.join()).toMatch(/ignored/);
    // The hint says the proxy must overwrite the header, not pass a client's through.
    expect(s.problems.join()).toMatch(/overwrites x-real-ip/);
  });
});
