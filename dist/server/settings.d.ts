import { type TrustedRanges } from "./ip.js";
/**
 * The Entra ID app staff sign in through. Both values are public (the browser
 * needs them to start a sign-in); there is no client secret, as the app is
 * registered as a single-page application.
 */
export type EntraSettings = {
    tenantId: string;
    clientId: string;
};
export type GateSettings = {
    /** NODE_ENV=development: the only place the gate may be off. */
    development: boolean;
    ranges: TrustedRanges;
    /** Whether `x-real-ip` comes from a proxy we trust (VERCEL=1 or TRUST_PROXY_HEADERS=1). */
    trustProxyHeaders: boolean;
    /** Undefined until both ids are set and well formed. */
    entra?: EntraSettings;
    /**
     * Security group object ids, any one of which lets a person in. Empty means
     * any account the tenant issues a token for this app to (with "Assignment
     * required" on, only the people and groups assigned to it).
     */
    allowedGroups: string[];
    /** What is wrong with the configuration, for a log line. Never contains a value. */
    problems: string[];
};
export type Env = Record<string, string | undefined>;
/**
 * Reads the gate's configuration from the environment on every call, so a
 * test can stub a variable and see it take effect. Variables:
 *
 * - NEXT_PUBLIC_MSAL_TENANT_ID, NEXT_PUBLIC_MSAL_CLIENT_ID: the Entra app
 * - AUTH_TRUSTED_IP_RANGES: the trusted-network allow list (optional)
 * - AUTH_ALLOWED_GROUP_IDS: security groups, any one of which is enough (optional)
 * - TRUST_PROXY_HEADERS=1: trust `x-real-ip` off Vercel. Only behind a proxy that
 *   overwrites `x-real-ip` with the connecting address; one that passes a client's
 *   own header through lets anyone claim a trusted address.
 */
export declare function readSettings(env?: Env): GateSettings;
/** Whether staff off the trusted network have a way in. */
export declare function canSignIn(settings: GateSettings): settings is GateSettings & {
    entra: EntraSettings;
};
/**
 * Whether the gate applies at all. FAIL CLOSED: everywhere but
 * NODE_ENV=development it always applies, and nothing configured means nobody
 * gets in, never everybody. In development it stays out of the way until
 * something is configured, so a fresh checkout runs without an app registration.
 */
export declare function isGateEnforced(settings: GateSettings): boolean;
