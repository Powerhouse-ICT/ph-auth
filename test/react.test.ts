import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearSignedIn, isSignedInHere, markSignedIn, refreshTick } from "../src/client/react.js";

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

type Reply = { ok: boolean; reason?: string } | undefined;
const session = (reply: () => Promise<Reply>) => {
  const calls = { load: 0, refresh: 0 };
  const load = async () => {
    calls.load += 1;
    return { isConfigured: true, refreshSession: async () => ((calls.refresh += 1), reply()) };
  };
  return { load, calls };
};

beforeEach(() => {
  (globalThis as { window?: unknown }).window = { sessionStorage: new MemoryStorage() };
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("refreshTick", () => {
  it("does nothing, and never loads MSAL, in a tab nobody signed in", async () => {
    const s = session(async () => ({ ok: true }));
    await refreshTick(s.load);
    expect(s.calls.load).toBe(0);
  });

  it("picks up a sign-in made after mount (the flag is read every tick)", async () => {
    const s = session(async () => ({ ok: true }));
    await refreshTick(s.load);
    markSignedIn();
    await refreshTick(s.load);
    expect(s.calls.refresh).toBe(1);
  });

  it("a lapsed cookie is just renewed: the flag stays and the next tick refreshes again", async () => {
    markSignedIn();
    const s = session(async () => ({ ok: false, reason: "network" }));
    await refreshTick(s.load);
    expect(isSignedInHere()).toBe(true);
    await refreshTick(s.load);
    expect(s.calls.refresh).toBe(2);
  });

  it("a real sign-out clears the flag, and refreshing stops", async () => {
    markSignedIn();
    const s = session(async () => ({ ok: false, reason: "signed-out" }));
    await refreshTick(s.load);
    expect(isSignedInHere()).toBe(false);
    await refreshTick(s.load);
    expect(s.calls.refresh).toBe(1);
  });

  it("a stale signed-out reply never clears a newer sign-in's mark", async () => {
    markSignedIn();
    const s = session(async () => {
      clearSignedIn();
      markSignedIn(); // a new sign-in lands while the old refresh is in flight
      return { ok: false, reason: "signed-out" };
    });
    await refreshTick(s.load);
    expect(isSignedInHere()).toBe(true);
  });
});
