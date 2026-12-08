/**
 * The per-tab "signed in here" mark, in sessionStorage. Shared by the sign-in
 * client (which sets and clears it) and the React refresh hook (which reads it),
 * with no React or MSAL import, so either entry can use it.
 */
export const SIGNED_IN_FLAG = "entra-gate-signed-in";
function storage() {
    try {
        return window.sessionStorage;
    }
    catch {
        return undefined;
    }
}
/** Marks this tab signed in. Each sign-in gets a fresh mark, so a stale reply cannot clear a newer one. */
export function markSignedIn(flag = SIGNED_IN_FLAG) {
    try {
        storage()?.setItem(flag, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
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
export function signedInMark(flag) {
    try {
        return storage()?.getItem(flag) || undefined;
    }
    catch {
        return undefined;
    }
}
export function isSignedInHere(flag = SIGNED_IN_FLAG) {
    return signedInMark(flag) !== undefined;
}
