import { describe, expect, it } from "vitest";

import { clientIp, isTrustedIp, normaliseIp, parseRanges } from "../src/server/ip.js";
import { headers } from "./helpers.js";

// RFC 5737 / RFC 3849 documentation ranges only.
const RANGES = "203.0.113.0/24, 198.51.100.7 2001:db8:abcd::/48";

describe("parseRanges", () => {
  it("reads v4 CIDR, a bare host and v6 CIDR", () => {
    const r = parseRanges(RANGES);
    expect(r.size).toBe(3);
    expect(r.invalid).toEqual([]);
  });

  it("keeps bad entries aside rather than throwing", () => {
    const r = parseRanges("203.0.113.0/24,not-an-ip,10.0.0.0/33,10.0.0.0/8/1,10.1.0.0/,2001:db8::/129");
    expect(r.size).toBe(1);
    expect(r.invalid).toEqual(["not-an-ip", "10.0.0.0/33", "10.0.0.0/8/1", "10.1.0.0/", "2001:db8::/129"]);
  });

  it("is empty for nothing", () => {
    expect(parseRanges(undefined).size).toBe(0);
    expect(parseRanges("  ").size).toBe(0);
  });
});

describe("isTrustedIp", () => {
  const r = parseRanges(RANGES);

  it("matches inside, refuses outside", () => {
    expect(isTrustedIp("203.0.113.55", r)).toBe(true);
    expect(isTrustedIp("198.51.100.7", r)).toBe(true);
    expect(isTrustedIp("198.51.100.8", r)).toBe(false);
    expect(isTrustedIp("2001:db8:abcd:1::5", r)).toBe(true);
    expect(isTrustedIp("2001:db8:abce::5", r)).toBe(false);
  });

  it("unwraps IPv4-mapped IPv6", () => {
    expect(normaliseIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(isTrustedIp("::ffff:203.0.113.9", r)).toBe(true);
  });

  it("refuses junk, lists, and an empty allow list", () => {
    expect(isTrustedIp(undefined, r)).toBe(false);
    expect(isTrustedIp("", r)).toBe(false);
    expect(isTrustedIp("203.0.113.9, 1.2.3.4", r)).toBe(false);
    expect(isTrustedIp("203.0.113.9:443", r)).toBe(false);
    expect(isTrustedIp("203.0.113.9", parseRanges(""))).toBe(false);
  });
});

describe("clientIp (spoofing)", () => {
  it("reads x-real-ip on Vercel", () => {
    expect(clientIp(headers({ "x-real-ip": "203.0.113.9" }), { VERCEL: "1" })).toBe("203.0.113.9");
  });

  it("reads x-real-ip behind a proxy the operator vouches for", () => {
    expect(clientIp(headers({ "x-real-ip": "203.0.113.9" }), { TRUST_PROXY_HEADERS: "1" })).toBe("203.0.113.9");
  });

  it("ignores x-real-ip where no proxy is trusted (a local container)", () => {
    expect(clientIp(headers({ "x-real-ip": "203.0.113.9" }), {})).toBeUndefined();
    expect(clientIp(headers({ "x-real-ip": "203.0.113.9" }), { VERCEL: "0", TRUST_PROXY_HEADERS: "true" })).toBeUndefined();
  });

  it("never reads x-forwarded-for, even on Vercel", () => {
    expect(clientIp(headers({ "x-forwarded-for": "203.0.113.9" }), { VERCEL: "1" })).toBeUndefined();
    expect(
      clientIp(headers({ "x-forwarded-for": "203.0.113.9, 192.0.2.1", "x-real-ip": "192.0.2.1" }), { VERCEL: "1" }),
    ).toBe("192.0.2.1");
  });
});
