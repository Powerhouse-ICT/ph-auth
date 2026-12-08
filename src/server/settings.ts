import { parseRanges, proxyHeadersTrusted, type TrustedRanges } from "./ip.js";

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

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const read = (env: Env, name: string) => env[name]?.trim() || undefined;

const list = (value: string | undefined) =>
  (value ?? "")
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

let rangeCache: { source: string | undefined; ranges: TrustedRanges } | undefined;

function rangesFor(source: string | undefined): TrustedRanges {
  if (!rangeCache || rangeCache.source !== source) {
    rangeCache = { source, ranges: parseRanges(source) };
  }
  return rangeCache.ranges;
}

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
export function readSettings(env: Env = process.env): GateSettings {
  const tenantId = read(env, "NEXT_PUBLIC_MSAL_TENANT_ID");
  const clientId = read(env, "NEXT_PUBLIC_MSAL_CLIENT_ID");
  const ranges = rangesFor(read(env, "AUTH_TRUSTED_IP_RANGES"));
  const trustProxyHeaders = proxyHeadersTrusted(env);
  const problems: string[] = [];
  const allowedGroups = list(read(env, "AUTH_ALLOWED_GROUP_IDS")).map((g) => g.toLowerCase());
  const badGroups = allowedGroups.filter((g) => !GUID.test(g));
  if (badGroups.length > 0) {
    problems.push(`AUTH_ALLOWED_GROUP_IDS has ${badGroups.length} entr${badGroups.length === 1 ? "y that is not a GUID" : "ies that are not GUIDs"}`);
  }

  let entra: EntraSettings | undefined;
  if (tenantId && clientId) {
    if (GUID.test(tenantId) && GUID.test(clientId)) {
      entra = { tenantId: tenantId.toLowerCase(), clientId: clientId.toLowerCase() };
    } else {
      problems.push("NEXT_PUBLIC_MSAL_TENANT_ID / NEXT_PUBLIC_MSAL_CLIENT_ID must be GUIDs");
    }
  } else if (tenantId || clientId) {
    problems.push("only one of NEXT_PUBLIC_MSAL_TENANT_ID / NEXT_PUBLIC_MSAL_CLIENT_ID is set");
  }
  if (ranges.invalid.length > 0) {
    problems.push(`AUTH_TRUSTED_IP_RANGES has ${ranges.invalid.length} unreadable entr${ranges.invalid.length === 1 ? "y" : "ies"}`);
  }
  if (ranges.size > 0 && !trustProxyHeaders) {
    problems.push("AUTH_TRUSTED_IP_RANGES is ignored: not on Vercel and TRUST_PROXY_HEADERS is not 1 (set it only behind a proxy that overwrites x-real-ip)");
  }

  return {
    development: env.NODE_ENV === "development",
    ranges,
    trustProxyHeaders,
    entra,
    allowedGroups,
    problems,
  };
}

/** Whether staff off the trusted network have a way in. */
export function canSignIn(
  settings: GateSettings,
): settings is GateSettings & { entra: EntraSettings } {
  return Boolean(settings.entra);
}

/**
 * Whether the gate applies at all. FAIL CLOSED: everywhere but
 * NODE_ENV=development it always applies, and nothing configured means nobody
 * gets in, never everybody. In development it stays out of the way until
 * something is configured, so a fresh checkout runs without an app registration.
 */
export function isGateEnforced(settings: GateSettings): boolean {
  if (!settings.development) return true;
  return settings.ranges.size > 0 || canSignIn(settings);
}
