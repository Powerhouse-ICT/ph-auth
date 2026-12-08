export declare const SIGNED_IN_FLAG = "entra-gate-signed-in";
/** Marks this tab signed in. Each sign-in gets a fresh mark, so a stale reply cannot clear a newer one. */
export declare function markSignedIn(flag?: string): void;
export declare function clearSignedIn(flag?: string): void;
export declare function isSignedInHere(flag?: string): boolean;
type Refreshable = {
    isConfigured: boolean;
    refreshSession(): Promise<{
        ok: boolean;
        reason?: string;
    } | undefined | void>;
};
/**
 * One refresh tick. The flag is read on every tick, so a tab that signs in
 * without a full reload is picked up, and MSAL is never loaded where nobody
 * signed in. Only a real sign-out (the server's `signed-out`) clears the flag,
 * and only the mark this tick started with; a cookie that merely lapsed (a
 * sleeping laptop) is renewed on the next tick.
 */
export declare function refreshTick(load: () => Promise<Refreshable>, flag?: string): Promise<void>;
export declare function useSessionRefresh(load: () => Promise<Refreshable>, options?: {
    flag?: string;
    intervalMs?: number;
}): void;
export {};
