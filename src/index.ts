// Server side. Pulls in node:net, so it must stay out of client bundles: the
// browser side is "@powerhouse-ict/entra-gate/client".
export { decideAccess } from "./server/gate.js";
export type { AccessDecision, AccessReason, AccessRequest, TokenVerifier } from "./server/gate.js";
export { bearerToken, verifyIdToken } from "./server/token.js";
export type { IdTokenClaims, Verified } from "./server/token.js";
export {
  clientIp,
  isTrustedIp,
  normaliseIp,
  parseRanges,
  proxyHeadersTrusted,
} from "./server/ip.js";
export type { ProxyEnv, TrustedRanges } from "./server/ip.js";
export { canSignIn, isGateEnforced, readSettings } from "./server/settings.js";
export type { EntraSettings, Env, GateSettings } from "./server/settings.js";
export { readCookie } from "./server/cookies.js";
export { DEFAULT_AUTH_PREFIX, publicPathMatcher, safeReturnPath } from "./core/paths.js";
export type { PublicPaths } from "./core/paths.js";
