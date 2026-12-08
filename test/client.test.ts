import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Placeholder GUIDs only.
const TENANT = "00000000-0000-0000-0000-000000000001";
const CLIENT = "00000000-0000-0000-0000-000000000002";

// A token whose exp is an hour out, so silent refresh hands back the cached one.
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ID_TOKEN = `${b64({ alg: "RS256" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const ACCOUNT = { homeAccountId: "x", username: "someone" };
const msal = vi.hoisted(() => ({ configs: [] as { auth: { redirectUri: string } }[], logouts: [] as unknown[] }));

vi.mock("@azure/msal-browser", () => {
  class InteractionRequiredAuthError extends Error {}
  class PublicClientApplication {
    private active: unknown;
    constructor(config: { auth: { redirectUri: string } }) {
      msal.configs.push(config);
    }
    async initialize() {}
    async handleRedirectPromise() {
      return { account: ACCOUNT, idToken: ID_TOKEN, state: "/wall" };
    }
    setActiveAccount(a: unknown) {
      this.active = a;
    }
    getActiveAccount() {
      return this.active;
    }
    getAllAccounts() {
      return this.active ? [this.active] : [];
    }
    async acquireTokenSilent() {
      return { idToken: ID_TOKEN };
    }
    async logoutRedirect(request: unknown) {
      msal.logouts.push(request);
    }
  }
  return { InteractionRequiredAuthError, PublicClientApplication };
});

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

const posts: unknown[] = [];
beforeEach(() => {
  posts.length = 0;
  msal.configs.length = 0;
  msal.logouts.length = 0;
  (globalThis as { window?: unknown }).window = {
    sessionStorage: new MemoryStorage(),
    location: { origin: "https://app.example" },
  };
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    posts.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ ok: true, expiresIn: 3600 }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { window?: unknown }).window;
});

describe("documented wiring: completeSignIn + useSessionRefresh, no manual markSignedIn", () => {
  it("sign-in marks the tab, refresh then renews, sign-out clears the mark", async () => {
    const { createMsalSession } = await import("../src/client/index.js");
    const { isSignedInHere, refreshTick } = await import("../src/client/react.js");
    const session = createMsalSession({ clientId: CLIENT, tenantId: TENANT });

    expect(isSignedInHere()).toBe(false);
    const outcome = await session.completeSignIn("/wall");
    expect(outcome).toEqual({ kind: "signed-in", returnTo: "/wall" });
    expect(isSignedInHere()).toBe(true);
    expect(posts).toEqual([{ idToken: ID_TOKEN }]);

    await refreshTick(async () => session);
    expect(posts[1]).toEqual({ idToken: ID_TOKEN, refresh: true });

    await session.signOut();
    expect(isSignedInHere()).toBe(false);
    await refreshTick(async () => session);
    expect(posts).toHaveLength(2);
  });

  it("a refused sign-in does not mark the tab", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ reason: "not-in-group" }), { status: 403 }));
    const { createMsalSession } = await import("../src/client/index.js");
    const { isSignedInHere } = await import("../src/client/react.js");
    const outcome = await createMsalSession({ clientId: CLIENT, tenantId: TENANT }).completeSignIn("/wall");
    expect(outcome).toMatchObject({ kind: "refused", status: 403 });
    expect(isSignedInHere()).toBe(false);
  });
});

describe("redirect URIs", () => {
  it("Entra replies to the sign-in page by default, not the (maybe ungated) site root", async () => {
    const { createMsalSession } = await import("../src/client/index.js");
    const session = createMsalSession({ clientId: CLIENT, tenantId: TENANT });
    await session.completeSignIn("/admin");
    expect(msal.configs[0]!.auth.redirectUri).toBe("https://app.example/auth/login");
    await session.signOut();
    expect(msal.logouts[0]).toMatchObject({ postLogoutRedirectUri: "https://app.example" });
  });

  it("honours loginPath and an explicit redirectUri", async () => {
    const { createMsalSession } = await import("../src/client/index.js");
    await createMsalSession({ clientId: CLIENT, tenantId: TENANT, loginPath: "/signin" }).completeSignIn("/");
    expect(msal.configs[0]!.auth.redirectUri).toBe("https://app.example/signin");
    await createMsalSession({ clientId: CLIENT, tenantId: TENANT, redirectUri: "https://app.example/cb" }).completeSignIn("/");
    expect(msal.configs[1]!.auth.redirectUri).toBe("https://app.example/cb");
  });
});
