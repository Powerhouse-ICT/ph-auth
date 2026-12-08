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
function storage() {
    try {
        return window.sessionStorage;
    }
    catch {
        return undefined;
    }
}
export function markSignedIn(flag = SIGNED_IN_FLAG) {
    try {
        storage()?.setItem(flag, "1");
    }
    catch {
        // Without storage the tab just is not refreshed; the gate sends them to sign in.
    }
}
export function clearSignedIn(flag = SIGNED_IN_FLAG) {
    try {
        storage()?.removeItem(flag);
    }
    catch {
        // As above.
    }
}
export function isSignedInHere(flag = SIGNED_IN_FLAG) {
    try {
        return storage()?.getItem(flag) === "1";
    }
    catch {
        return false;
    }
}
export function useSessionRefresh(load, options = {}) {
    const { flag = SIGNED_IN_FLAG, intervalMs = DEFAULT_INTERVAL_MS } = options;
    useEffect(() => {
        if (!isSignedInHere(flag))
            return;
        let stopped = false;
        const refresh = async () => {
            if (stopped)
                return;
            try {
                const session = await load();
                if (!session.isConfigured)
                    return;
                const result = await session.refreshSession();
                // Signed out in another tab: stop refreshing here rather than retry forever.
                if (result && !result.ok && result.reason === "signed-out") {
                    stopped = true;
                    clearSignedIn(flag);
                    window.clearInterval(timer);
                }
            }
            catch {
                // The next page load sends them through sign-in if it really lapsed.
            }
        };
        void refresh();
        const timer = window.setInterval(() => void refresh(), intervalMs);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
        // `load` is expected to be stable; re-running on each render would restart the timer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flag, intervalMs]);
}
