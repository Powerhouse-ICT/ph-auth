/** The value of one cookie from a `Cookie` request header. */
export function readCookie(header, name) {
    if (!header)
        return undefined;
    for (const part of header.split(";")) {
        const eq = part.indexOf("=");
        if (eq < 0)
            continue;
        if (part.slice(0, eq).trim() !== name)
            continue;
        const value = part.slice(eq + 1).trim();
        return value || undefined;
    }
    return undefined;
}
/** A JWT is three base64url segments; nothing else goes into the cookie. */
export const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const COOKIE_NAME = /^[A-Za-z0-9_-]+$/;
export function assertCookieName(name) {
    if (!COOKIE_NAME.test(name))
        throw new Error(`entra-gate: bad cookie name "${name}"`);
}
/** `Set-Cookie` for the session: HttpOnly, SameSite=Lax (rides an ordinary link in), Secure on https. */
export function sessionCookie(name, value, maxAgeSeconds, secure) {
    const parts = [
        `${name}=${value}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    ];
    if (secure)
        parts.push("Secure");
    return parts.join("; ");
}
export function clearedCookie(name, secure) {
    return sessionCookie(name, "", 0, secure);
}
