/**
 * The per-tab "signed in here" mark, in sessionStorage. Shared by the sign-in
 * client (which sets and clears it) and the React refresh hook (which reads it),
 * with no React or MSAL import, so either entry can use it.
 */
export declare const SIGNED_IN_FLAG = "entra-gate-signed-in";
/** Marks this tab signed in. Each sign-in gets a fresh mark, so a stale reply cannot clear a newer one. */
export declare function markSignedIn(flag?: string): void;
export declare function clearSignedIn(flag?: string): void;
export declare function signedInMark(flag: string): string | undefined;
export declare function isSignedInHere(flag?: string): boolean;
