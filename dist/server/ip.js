import { BlockList, isIP } from "node:net";
// An IPv4 address carried in IPv6 form, as dual-stack servers report it.
const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;
/** `::ffff:192.0.2.1` → `192.0.2.1`; undefined for anything that is not an address. */
export function normaliseIp(raw) {
    const value = raw.trim();
    const address = IPV4_MAPPED.exec(value)?.[1] ?? value;
    return isIP(address) ? address : undefined;
}
/** Comma- or whitespace-separated CIDR ranges, IPv4 or IPv6. A bare address is one host. */
export function parseRanges(source) {
    const list = new BlockList();
    const invalid = [];
    let size = 0;
    for (const entry of (source ?? "").split(/[\s,]+/)) {
        if (!entry)
            continue;
        const [network, prefixText, ...rest] = entry.split("/");
        const family = isIP(network ?? "");
        const maxPrefix = family === 4 ? 32 : 128;
        const prefix = prefixText === undefined ? maxPrefix : Number(prefixText);
        if (!family ||
            rest.length > 0 ||
            prefixText === "" ||
            !Number.isInteger(prefix) ||
            prefix < 0 ||
            prefix > maxPrefix) {
            invalid.push(entry);
            continue;
        }
        list.addSubnet(network, prefix, family === 4 ? "ipv4" : "ipv6");
        size += 1;
    }
    return { list, size, invalid };
}
/** Whether the address falls inside any of the ranges. */
export function isTrustedIp(ip, ranges) {
    if (!ip || ranges.size === 0)
        return false;
    const address = normaliseIp(ip);
    if (!address)
        return false;
    return ranges.list.check(address, isIP(address) === 4 ? "ipv4" : "ipv6");
}
/** Whether a proxy we trust sets `x-real-ip` in front of this app. */
export function proxyHeadersTrusted(env) {
    return env.VERCEL === "1" || env.TRUST_PROXY_HEADERS === "1";
}
/**
 * The caller's address as the trusted proxy reports it, or undefined where no
 * proxy is trusted (a local container, say), since there the client could have
 * written the header itself.
 */
export function clientIp(headers, env = process.env) {
    if (!proxyHeadersTrusted(env))
        return undefined;
    return headers.get("x-real-ip")?.trim() || undefined;
}
