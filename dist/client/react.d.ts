export declare const SIGNED_IN_FLAG = "entra-gate-signed-in";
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
export declare function useSessionRefresh(load: () => Promise<Refreshable>, options?: {
    flag?: string;
    intervalMs?: number;
}): void;
export {};
