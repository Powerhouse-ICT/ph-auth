import { BlockList } from "node:net";
/**
 * The trusted-network allow list. From an address in AUTH_TRUSTED_IP_RANGES
 * nobody is asked to sign in.
 *
 * The ranges are the sites' PUBLIC egress addresses (what the host sees), not
 * LAN ranges. The caller's address is read from `x-real-ip` ONLY, and only
 * where a proxy in front of the app sets that header itself: on Vercel
 * (VERCEL=1), or where the operator says so (TRUST_PROXY_HEADERS=1).
 * `x-forwarded-for` is never read: a client can put any address at its front.
 */
export type TrustedRanges = {
    list: BlockList;
    size: number;
    /** Entries that could not be read. Kept, not thrown, so one typo does not lock out every other range. */
    invalid: string[];
};
/** `::ffff:192.0.2.1` → `192.0.2.1`; undefined for anything that is not an address. */
export declare function normaliseIp(raw: string): string | undefined;
/** Comma- or whitespace-separated CIDR ranges, IPv4 or IPv6. A bare address is one host. */
export declare function parseRanges(source: string | undefined): TrustedRanges;
/** Whether the address falls inside any of the ranges. */
export declare function isTrustedIp(ip: string | undefined, ranges: TrustedRanges): boolean;
export type ProxyEnv = {
    VERCEL?: string | undefined;
    TRUST_PROXY_HEADERS?: string | undefined;
};
/** Whether a proxy we trust sets `x-real-ip` in front of this app. */
export declare function proxyHeadersTrusted(env: ProxyEnv): boolean;
/**
 * The caller's address as the trusted proxy reports it, or undefined where no
 * proxy is trusted (a local container, say), since there the client could have
 * written the header itself.
 */
export declare function clientIp(headers: Headers, env?: ProxyEnv): string | undefined;
