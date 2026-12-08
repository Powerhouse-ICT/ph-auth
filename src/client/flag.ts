/**
 * The per-tab "signed in here" mark, in sessionStorage. Shared by the sign-in
 * client (which sets and clears it) and the React refresh hook (which reads it),
 * with no React or MSAL import, so either entry can use it.
 */
export const SIGNED_IN_FLAG = "entra-gate-signed-in";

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

export function signedInMark(flag: string): string | undefined {
  try {
    return storage()?.getItem(flag) || undefined;
  } catch {
    return undefined;
  }
}

export function isSignedInHere(flag: string = SIGNED_IN_FLAG): boolean {
  return signedInMark(flag) !== undefined;
}
