export { clearSignedIn, isSignedInHere, markSignedIn, SIGNED_IN_FLAG } from "./flag.js";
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
