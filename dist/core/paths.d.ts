/**
 * Path helpers that are safe in any bundle: no Node built-ins, no MSAL.
 */
/** Where the sign-in flow lives. Everything beneath it is public: it cannot sit behind itself. */
export declare const DEFAULT_AUTH_PREFIX = "/auth/";
/**
 * Where to send someone after signing in, kept to this site. Anything that is
 * not a plain same-origin path (`//evil.example`, `/\evil.example`, dot-segment
 * spellings such as `/.//evil.example`, a full URL, or a path back into the
 * sign-in flow) falls back to "/", so the sign-in flow
 * cannot bounce a member of staff somewhere else.
 */
export declare function safeReturnPath(value: string | null | undefined, authPrefix?: string): string;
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
/**
 * Builds the test for which paths skip the gate. The sign-in flow and a few
 * browser fetches are always public; the app names the rest. Matching is on
 * the pathname a URL parser normalised (dot segments resolved, including
 * `%2e%2e`), never a raw string, so `/auth/../api/x` cannot pass as a sign-in
 * path. Percent-escapes are NOT decoded here: an encoded spelling such as
 * `/%61uth/login` simply fails to match and stays gated, which only narrows
 * what is public.
 */
export declare function publicPathMatcher(paths?: PublicPaths): (pathname: string) => boolean;
/**
 * The pathname with each segment percent-decoded (an encoded "/" is kept as
 * `%2F`, so segments cannot merge) and dot segments resolved again: the path a
 * router that decodes would serve. Undefined if it does not decode.
 */
export declare function decodedPath(pathname: string): string | undefined;
