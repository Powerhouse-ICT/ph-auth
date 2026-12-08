/**
 * Path helpers that are safe in any bundle: no Node built-ins, no MSAL.
 */
/** Where the sign-in flow lives. Everything beneath it is public: it cannot sit behind itself. */
export const DEFAULT_AUTH_PREFIX = "/auth/";
/**
 * Where to send someone after signing in, kept to this site. Anything that is
 * not a plain same-origin path (`//evil.example`, `/\evil.example`, a full URL,
 * or a path back into the sign-in flow) falls back to "/", so the sign-in flow
 * cannot bounce a member of staff somewhere else.
 */
export function safeReturnPath(value, authPrefix = DEFAULT_AUTH_PREFIX) {
    if (!value || !value.startsWith("/"))
        return "/";
    if (value.startsWith("//") || value.startsWith("/\\"))
        return "/";
    try {
        const url = new URL(value, "http://localhost");
        if (url.origin !== "http://localhost")
            return "/";
        if (url.pathname.startsWith(authPrefix))
            return "/";
        return `${url.pathname}${url.search}`;
    }
    catch {
        return "/";
    }
}
/** Always public, whatever the app adds. */
const BASE_EXACT = ["/favicon.ico", "/robots.txt", "/manifest.webmanifest"];
/**
 * Builds the test for which paths skip the gate. The sign-in flow and a few
 * browser fetches are always public; the app names the rest. Matching is on
 * the decoded, normalised pathname a URL parser produced, never a raw string,
 * so `/auth/../api/x` cannot pass as a sign-in path.
 */
export function publicPathMatcher(paths = {}) {
    const authPrefix = paths.authPrefix ?? DEFAULT_AUTH_PREFIX;
    const exact = new Set([...BASE_EXACT, ...(paths.exact ?? [])]);
    const prefixes = [authPrefix, ...(paths.prefixes ?? [])];
    const patterns = paths.patterns ?? [];
    return (pathname) => {
        const path = normalisePath(pathname);
        if (path === undefined)
            return false;
        return (exact.has(path) ||
            prefixes.some((prefix) => path.startsWith(prefix)) ||
            patterns.some((pattern) => pattern.test(path)));
    };
}
/** Resolves dot segments and decodes nothing further; undefined if it is not a path. */
function normalisePath(pathname) {
    if (!pathname.startsWith("/"))
        return undefined;
    try {
        return new URL(pathname, "http://localhost").pathname;
    }
    catch {
        return undefined;
    }
}
