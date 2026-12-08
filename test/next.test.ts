import { beforeAll, describe, expect, it } from "vitest";

import { createGate, createSessionRoute } from "../src/next/index.js";
import { readSettings, type Env } from "../src/server/settings.js";
import { verifyIdToken } from "../src/server/token.js";
import { CLIENT, GROUP, makeKeys, OTHER_CLIENT, TENANT, type Keys } from "./helpers.js";

let keys: Keys;
beforeAll(async () => {
  keys = await makeKeys();
});

const BASE: Env = {
  NODE_ENV: "production",
  NEXT_PUBLIC_MSAL_TENANT_ID: TENANT,
  NEXT_PUBLIC_MSAL_CLIENT_ID: CLIENT,
  AUTH_TRUSTED_IP_RANGES: "203.0.113.0/24",
  VERCEL: "1",
};

const COOKIE = "app_id_token";

function gateFor(env: Env, extra: Partial<Parameters<typeof createGate>[0]> = {}) {
  return createGate({
    cookieName: COOKIE,
    appName: "Test",
    publicPaths: { exact: ["/api/health"] },
    settings: () => readSettings(env),
    verify: (t, e, g) => verifyIdToken(t, e, g, keys.jwks),
    ...extra,
  });
}

const req = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) =>
  new Request(`https://app.example${path}`, { ...init, headers });

describe("createGate", () => {
  it("lets public paths through", async () => {
    expect(await gateFor(BASE)(req("/api/health"))).toBeUndefined();
    expect(await gateFor(BASE)(req("/auth/login"))).toBeUndefined();
  });

  it("lets the trusted network through on Vercel", async () => {
    expect(await gateFor(BASE)(req("/", { "x-real-ip": "203.0.113.5" }))).toBeUndefined();
  });

  it("SPOOF: a forged x-forwarded-for does not get in", async () => {
    const res = await gateFor(BASE)(req("/api/data", { "x-forwarded-for": "203.0.113.5" }));
    expect(res?.status).toBe(401);
  });

  it("SPOOF: x-real-ip is not believed off Vercel", async () => {
    const env = { ...BASE, VERCEL: undefined };
    const res = await gateFor(env)(req("/api/data", { "x-real-ip": "203.0.113.5" }));
    expect(res?.status).toBe(401);
  });

  it("x-real-ip is believed behind a proxy the operator vouches for", async () => {
    const env = { ...BASE, VERCEL: undefined, TRUST_PROXY_HEADERS: "1" };
    expect(await gateFor(env)(req("/", { "x-real-ip": "203.0.113.5" }))).toBeUndefined();
  });

  it("API: 401 JSON with no-store when signed out", async () => {
    const res = (await gateFor(BASE)(req("/api/data")))!;
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ reason: "sign-in-required" });
  });

  it("page: 302 to sign-in with a safe returnTo", async () => {
    const res = (await gateFor(BASE)(req("/wall?x=1")))!;
    expect(res.status).toBe(302);
    const location = res.headers.get("location")!;
    // absolute: Next's adapter parses it with no base (`new NextURL(location)`)
    const to = new URL(location);
    expect(to.origin).toBe(new URL(req("/").url).origin);
    expect(to.pathname).toBe("/auth/login");
    expect(to.searchParams.get("returnTo")).toBe("/wall?x=1");
  });

  it("the redirect is same-origin with request.url, so Next relativizes it (TLS proxy keeps its host)", async () => {
    const gate = gateFor({ ...BASE, VERCEL: undefined, TRUST_PROXY_HEADERS: "1" });
    const res = (await gate(new Request("http://localhost:3000/wall")))!;
    expect(res.headers.get("location")).toBe("http://localhost:3000/auth/login?returnTo=%2Fwall");
    expect(() => new URL(res.headers.get("location")!)).not.toThrow();
  });

  it("accepts a valid token from the cookie or as Bearer", async () => {
    const token = await keys.sign();
    expect(await gateFor(BASE)(req("/api/data", { cookie: `x=1; ${COOKIE}=${token}` }))).toBeUndefined();
    expect(await gateFor(BASE)(req("/api/data", { authorization: `Bearer ${token}` }))).toBeUndefined();
  });

  it("refuses a token for another app, and a cookie under another name", async () => {
    const wrongAud = await keys.sign({}, { audience: OTHER_CLIENT });
    expect((await gateFor(BASE)(req("/api/data", { cookie: `${COOKIE}=${wrongAud}` })))?.status).toBe(401);
    const good = await keys.sign();
    expect((await gateFor(BASE)(req("/api/data", { cookie: `other_cookie=${good}` })))?.status).toBe(401);
  });

  it("403 when signed in but not in an allowed group", async () => {
    const env = { ...BASE, AUTH_ALLOWED_GROUP_IDS: GROUP };
    const token = await keys.sign({ groups: ["nope"] });
    const res = (await gateFor(env)(req("/api/data", { authorization: `Bearer ${token}` })))!;
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("Test");
  });

  it("403 with its own reason for group overage", async () => {
    const env = { ...BASE, AUTH_ALLOWED_GROUP_IDS: GROUP };
    const token = await keys.sign({ _claim_names: { groups: "src1" } });
    const res = (await gateFor(env)(req("/api/data", { authorization: `Bearer ${token}` })))!;
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe("groups-overage");
    const page = (await gateFor(env)(req("/", { authorization: `Bearer ${token}` })))!;
    expect(new URL(page.headers.get("location")!, "https://app.example").searchParams.get("reason")).toBe("groups-overage");
  });

  it("serves Next's build output to signed-out visitors (the sign-in page needs its scripts)", async () => {
    const gate = gateFor(BASE);
    expect(await gate(req("/_next/static/chunks/main-app.js"))).toBeUndefined();
    // the image optimiser can fetch gated local URLs, so it is not public
    expect((await gate(req("/_next/image?url=%2Fapi%2Fphotos%2F1&w=64&q=75")))?.status).toBe(302);
    expect((await gate(req("/_next/static/../../api/data")))?.status).toBe(401);
  });

  it("FAIL CLOSED: production with nothing configured refuses everyone", async () => {
    const res = (await gateFor({ NODE_ENV: "production" })(req("/")))!;
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!, "https://app.example").searchParams.get("reason")).toBe("sign-in-unavailable");
  });

  it("development with nothing configured is open", async () => {
    expect(await gateFor({ NODE_ENV: "development" })(req("/api/data"))).toBeUndefined();
  });

  it("protect limits the gate to some paths", async () => {
    const gate = gateFor(BASE, { protect: (p) => p === "/admin" || p.startsWith("/admin/") });
    expect(await gate(req("/wall"))).toBeUndefined();
    expect((await gate(req("/admin")))?.status).toBe(302);
  });

  it("protect: a percent-encoded spelling cannot slip past", async () => {
    const gate = gateFor(BASE, { protect: (p) => p === "/admin" || p.startsWith("/admin/") });
    for (const p of ["/%61dmin", "/%61%64%6d%69%6e/users", "/x/%2e%2e/admin", "/%2561dmin"]) {
      const decodedOnce = p === "/%2561dmin";
      const res = await gate(req(p));
      // "/%2561dmin" decodes once to "/%61dmin", which Next would not serve as /admin
      if (decodedOnce) expect(res).toBeUndefined();
      else expect(res?.status, p).toBe(302);
    }
    // an encoded slash never merges segments
    expect(await gate(req("/x%2Fadmin"))).toBeUndefined();
    // a path that does not decode is gated, not waved through
    expect((await gate(req("/%E0%A4%A")))?.status).toBe(302);
  });

  it("refuses a login path outside the auth prefix and a bad cookie name", () => {
    expect(() => createGate({ cookieName: COOKIE, loginPath: "/login" })).toThrow();
    expect(() => createGate({ cookieName: "a;b" })).toThrow();
  });
});

describe("createSessionRoute", () => {
  const route = () =>
    createSessionRoute({
      cookieName: COOKIE,
      settings: () => readSettings(BASE),
      verify: (t, e, g) => verifyIdToken(t, e, g, keys.jwks),
    });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    req("/auth/session", { "content-type": "application/json", ...headers }, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("stores a verified token in an HttpOnly, Secure, Lax cookie for the token's life", async () => {
    const token = await keys.sign();
    const res = await route().POST(post({ idToken: token }, { origin: "https://app.example" }));
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain(`${COOKIE}=${token}`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const maxAge = Number(/Max-Age=(\d+)/.exec(cookie)![1]);
    expect(maxAge).toBeGreaterThan(3500);
    expect(maxAge).toBeLessThanOrEqual(3600);
  });

  const MARKER = `${COOKIE}_signed_out`;

  it("sign-out leaves a marker, and refresh never revives the session past it", async () => {
    const out = route().DELETE(req("/auth/session", { origin: "https://app.example" }, { method: "DELETE" }));
    expect(out.status).toBe(204);
    const cookies = out.headers.get("set-cookie")!;
    expect(cookies).toContain(`${COOKIE}=; `);
    expect(cookies).toMatch(new RegExp(`${MARKER}=1; .*HttpOnly`));

    const res = await route().POST(
      post({ idToken: await keys.sign(), refresh: true }, { origin: "https://app.example", cookie: `${MARKER}=1` }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ reason: "signed-out" });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refresh renews a cookie that merely lapsed (no cookie, no marker)", async () => {
    const fresh = await keys.sign();
    const res = await route().POST(post({ idToken: fresh, refresh: true }, { origin: "https://app.example" }));
    expect(res.status).toBe(200);
    const cookies = res.headers.get("set-cookie")!;
    expect(cookies).toContain(`${COOKIE}=${fresh}`);
    expect(cookies).not.toContain(MARKER);
  });

  it("refresh never swaps the current cookie for another user's session (shared device)", async () => {
    // User B signed in after A signed out (marker cleared); A's leftover tab refreshes.
    const bCookie = await keys.sign({ oid: "user-b" });
    const aToken = await keys.sign({ oid: "user-a" });
    const res = await route().POST(
      post({ idToken: aToken, refresh: true }, { origin: "https://app.example", cookie: `${COOKIE}=${bCookie}` }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ reason: "signed-out" });
    expect(res.headers.get("set-cookie")).toBeNull();

    // An unreadable cookie counts as someone else's too.
    const junk = await route().POST(
      post({ idToken: aToken, refresh: true }, { origin: "https://app.example", cookie: `${COOKIE}=not.a.jwt` }),
    );
    expect(junk.status).toBe(401);
  });

  it("refresh renews the same user's cookie", async () => {
    const held = await keys.sign({ oid: "user-a" });
    const fresh = await keys.sign({ oid: "USER-A" });
    const res = await route().POST(
      post({ idToken: fresh, refresh: true }, { origin: "https://app.example", cookie: `${COOKIE}=${held}` }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain(`${COOKIE}=${fresh}`);
  });

  it("a real sign-in replaces any current cookie (it is the user's own choice)", async () => {
    const other = await keys.sign({ oid: "user-b" });
    const res = await route().POST(
      post({ idToken: await keys.sign({ oid: "user-a" }) }, { origin: "https://app.example", cookie: `${COOKIE}=${other}` }),
    );
    expect(res.status).toBe(200);
  });

  it("a real sign-in works past the marker and clears it", async () => {
    const res = await route().POST(
      post({ idToken: await keys.sign() }, { origin: "https://app.example", cookie: `${MARKER}=1` }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`${MARKER}=; .*Max-Age=0`));
  });

  it("never stores a token that would not pass the gate", async () => {
    const bad = await keys.sign({}, { audience: OTHER_CLIENT });
    const res = await route().POST(post({ idToken: bad }));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("413, not a silently dropped cookie, for a token too big to keep", async () => {
    const groups = Array.from({ length: 120 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
    const big = await keys.sign({ groups });
    expect(big.length).toBeGreaterThan(4000);
    const res = await route().POST(post({ idToken: big }, { origin: "https://app.example" }));
    expect(res.status).toBe(413);
    expect((await res.json()).reason).toBe("token-too-large");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refuses group overage at sign-in with its own reason", async () => {
    const r = createSessionRoute({
      cookieName: COOKIE,
      settings: () => readSettings({ ...BASE, AUTH_ALLOWED_GROUP_IDS: GROUP }),
      verify: (t, e, g) => verifyIdToken(t, e, g, keys.jwks),
    });
    const token = await keys.sign({ _claim_names: { groups: "src1" } });
    const res = await r.POST(post({ idToken: token }, { origin: "https://app.example" }));
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe("groups-overage");
  });

  it("400 for a malformed body or a non-JWT (no cookie injection)", async () => {
    expect((await route().POST(post("not json"))).status).toBe(400);
    expect((await route().POST(post({ idToken: "a.b.c; Domain=evil.example" }))).status).toBe(400);
  });

  it("refuses a cross-site POST", async () => {
    const token = await keys.sign();
    expect((await route().POST(post({ idToken: token }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await route().POST(post({ idToken: token }, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect((await route().POST(post({ idToken: token }, { origin: "null" }))).status).toBe(403);
  });

  it("behind a TLS proxy: same-site is judged from Origin vs Host, not request.url", async () => {
    const token = await keys.sign();
    const behindProxy = (origin: string) =>
      new Request("http://localhost:3000/auth/session", {
        method: "POST",
        headers: { "content-type": "application/json", host: "planner.example", origin },
        body: JSON.stringify({ idToken: token }),
      });
    const ok = await route().POST(behindProxy("https://planner.example"));
    expect(ok.status).toBe(200);
    // the browser is on https, so the cookie is Secure although the server saw http
    expect(ok.headers.get("set-cookie")).toMatch(/Secure/);
    expect((await route().POST(behindProxy("https://evil.example"))).status).toBe(403);
  });

  it("503 when sign-in is not configured", async () => {
    const r = createSessionRoute({ cookieName: COOKIE, settings: () => readSettings({ NODE_ENV: "production" }) });
    expect((await r.POST(post({ idToken: await keys.sign() }))).status).toBe(503);
  });

  it("DELETE clears the cookie", () => {
    const res = route().DELETE(req("/auth/session", {}, { method: "DELETE" }));
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`^${COOKIE}=; .*Max-Age=0`));
  });
});
