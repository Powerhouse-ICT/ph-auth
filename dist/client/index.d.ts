import { safeReturnPath } from "../core/paths.js";
export { safeReturnPath };
export type MsalSessionConfig = {
    clientId: string | undefined;
    tenantId: string | undefined;
    /** Must be registered on the app as an SPA redirect URI exactly. Default: this site's origin. */
    redirectUri?: string | undefined;
    /** Default "/auth/session". */
    sessionPath?: string;
    /** Default ["User.Read"]; the ID token comes back alongside. */
    scopes?: string[];
    /** sessionStorage key marking this tab signed in, read by `useSessionRefresh`. Default "entra-gate-signed-in". */
    signedInFlag?: string;
};
export type SessionResult = {
    ok: true;
    expiresIn: number;
} | {
    ok: false;
    status: number;
    reason?: string;
};
export type SignInOutcome = {
    kind: "signed-in";
    returnTo: string;
} | {
    kind: "redirecting";
} | {
    kind: "refused";
    status: number;
    reason?: string;
};
export declare function createMsalSession(config: MsalSessionConfig): {
    isConfigured: boolean;
    completeSignIn: (returnTo: string) => Promise<SignInOutcome>;
    refreshSession: () => Promise<SessionResult | undefined>;
    hasAccount: () => Promise<boolean>;
    signOut: () => Promise<void>;
};
export type MsalSession = ReturnType<typeof createMsalSession>;
