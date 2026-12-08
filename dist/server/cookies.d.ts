/** The value of one cookie from a `Cookie` request header. */
export declare function readCookie(header: string | null | undefined, name: string): string | undefined;
/** A JWT is three base64url segments; nothing else goes into the cookie. */
export declare const JWT_SHAPE: RegExp;
export declare function assertCookieName(name: string): void;
/** `Set-Cookie` for the session: HttpOnly, SameSite=Lax (rides an ordinary link in), Secure on https. */
export declare function sessionCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string;
export declare function clearedCookie(name: string, secure: boolean): string;
