/**
 * React side: keeps a signed-in tab's cookie ahead of its token's expiry, so a
 * screen left open off the trusted network keeps loading data rather than
 * meeting a 401 an hour in. In a tab where nobody signed in, it never loads MSAL.
 *
 *   useSessionRefresh(async () => (await import("@/lib/msal")).session);
 *
 * Mark the tab after a sign-in with `markSignedIn()`, and clear it on sign-out.
 */
import { useEffect } from "react";

export const SIGNED_IN_FLAG = "entra-gate-signed-in";

// Well inside an Entra ID token's hour: a refresh only fetches a new token once
// the current one has under ten minutes left, so most ticks cost nothing.
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

function storage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Marks this tab signed in. Each sign-in gets a fresh mark, so a stale reply cannot clear a newer one. */
export function markSignedIn(flag: string = SIGNED_IN_FLAG): void {
  try {
    storage()?.setItem(flag, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } catch {
    // Without storage the tab just is not refreshed; the gate sends them to sign in.
  }
}

export function clearSignedIn(flag: string = SIGNED_IN_FLAG): void {
  try {
    storage()?.removeItem(flag);
  } catch {
    // As above.
  }
}

function signedInMark(flag: string): string | undefined {
  try {
    return storage()?.getItem(flag) || undefined;
  } catch {
    return undefined;
  }
}

export function isSignedInHere(flag: string = SIGNED_IN_FLAG): boolean {
  return signedInMark(flag) !== undefined;
}

type Refreshable = {
  isConfigured: boolean;
  refreshSession(): Promise<{ ok: boolean; reason?: string } | undefined | void>;
};

/**
 * One refresh tick. The flag is read on every tick, so a tab that signs in
 * without a full reload is picked up, and MSAL is never loaded where nobody
 * signed in. Only a real sign-out (the server's `signed-out`) clears the flag,
 * and only the mark this tick started with; a cookie that merely lapsed (a
 * sleeping laptop) is renewed on the next tick.
 */
export async function refreshTick(load: () => Promise<Refreshable>, flag: string = SIGNED_IN_FLAG): Promise<void> {
  const mark = signedInMark(flag);
  if (!mark) return;
  try {
    const session = await load();
    if (!session.isConfigured) return;
    const result = await session.refreshSession();
    if (result && !result.ok && result.reason === "signed-out" && signedInMark(flag) === mark) {
      clearSignedIn(flag);
    }
  } catch {
    // The next tick tries again; the gate sends them through sign-in if it really lapsed.
  }
}

export function useSessionRefresh(
  load: () => Promise<Refreshable>,
  options: { flag?: string; intervalMs?: number } = {},
): void {
  const { flag = SIGNED_IN_FLAG, intervalMs = DEFAULT_INTERVAL_MS } = options;

  useEffect(() => {
    let stopped = false;
    const tick = () => {
      if (!stopped) void refreshTick(load, flag);
    };
    tick();
    const timer = window.setInterval(tick, intervalMs);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
    // `load` is expected to be stable; re-running on each render would restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flag, intervalMs]);
}
