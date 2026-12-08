/**
 * Path helpers that are safe in any bundle: no Node built-ins, no MSAL.
 */

/** Where the sign-in flow lives. Everything beneath it is public: it cannot sit behind itself. */
export const DEFAULT_AUTH_PREFIX = "/auth/";

/**
 * Where to send someone after signing in, kept to this site. Anything that is
 * not a plain same-origin path (`//evil.example`, `/\evil.example`, dot-segment
 * spellings such as `/.//evil.example`, a full URL, or a path back into the
 * sign-in flow) falls back to "/", so the sign-in flow
 * cannot bounce a member of staff somewhere else.
 */
export function safeReturnPath(
  value: string | null | undefined,
  authPrefix: string = DEFAULT_AUTH_PREFIX,
): string {
  if (!value || !value.startsWith("/")) return "/";
  if (value.startsWith("//") || value.startsWith("/\\")) return "/";

  try {
    const url = new URL(value, "http://localhost");
    if (url.origin !== "http://localhost") return "/";
    // Check the normalised path too: `/.//evil.example` parses to `//evil.example`.
    if (url.pathname.startsWith("//") || url.pathname.includes("\\")) return "/";
    if (url.pathname.startsWith(authPrefix)) return "/";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

export type PublicPaths = {
  /** Exact paths anyone may fetch, e.g. "/api/health". */
  exact?: readonly string[];
  /** Prefixes beneath which everything is public, e.g. "/icons/". Give them a trailing slash. */
  prefixes?: readonly string[];
  /** Anything else, e.g. /^\/[\w-]+\.svg$/ for loose SVGs at the root. */
  patterns?: readonly RegExp[];
  /** The sign-in flow's prefix. Default "/auth/". */
  authPrefix?: string;
};

/** Always public, whatever the app adds. */
const BASE_EXACT = ["/favicon.ico", "/robots.txt", "/manifest.webmanifest"];

/**
 * Next's build output: the sign-in page's own scripts load from here, so gating
 * it would lock out everyone off the trusted network. It holds only the built
 * app (the same for every visitor), never data.
 *
 * `/_next/image` is deliberately NOT here: the image optimiser fetches whatever
 * local URL `?url=` names (an API route, a `public/` file), so it stays gated.
 * An app whose sign-in page needs it can add it to `publicPaths.prefixes`.
 */
const BASE_PREFIXES = ["/_next/static/"];

/**
 * Builds the test for which paths skip the gate. The sign-in flow and a few
 * browser fetches are always public; the app names the rest. Matching is on
 * the pathname a URL parser normalised (dot segments resolved, including
 * `%2e%2e`), never a raw string, so `/auth/../api/x` cannot pass as a sign-in
 * path. Percent-escapes are NOT decoded here: an encoded spelling such as
 * `/%61uth/login` simply fails to match and stays gated, which only narrows
 * what is public.
 */
export function publicPathMatcher(
  paths: PublicPaths = {},
): (pathname: string) => boolean {
  const authPrefix = paths.authPrefix ?? DEFAULT_AUTH_PREFIX;
  const exact = new Set([...BASE_EXACT, ...(paths.exact ?? [])]);
  const prefixes = [authPrefix, ...BASE_PREFIXES, ...(paths.prefixes ?? [])];
  const patterns = paths.patterns ?? [];

  return (pathname: string) => {
    const path = normalisePath(pathname);
    if (path === undefined) return false;
    return (
      exact.has(path) ||
      prefixes.some((prefix) => path.startsWith(prefix)) ||
      patterns.some((pattern) => pattern.test(path))
    );
  };
}

/** Resolves dot segments and decodes nothing further; undefined if it is not a path. */
function normalisePath(pathname: string): string | undefined {
  if (!pathname.startsWith("/")) return undefined;
  try {
    return new URL(pathname, "http://localhost").pathname;
  } catch {
    return undefined;
  }
}

/**
 * The pathname with each segment percent-decoded (an encoded "/" is kept as
 * `%2F`, so segments cannot merge) and dot segments resolved again: the path a
 * router that decodes would serve. Undefined if it does not decode.
 */
export function decodedPath(pathname: string): string | undefined {
  if (!pathname.startsWith("/")) return undefined;
  try {
    const decoded = pathname
      .split("/")
      .map((segment) => decodeURIComponent(segment).replace(/\//g, "%2F"))
      .join("/");
    return normalisePath(decoded);
  } catch {
    return undefined;
  }
}
