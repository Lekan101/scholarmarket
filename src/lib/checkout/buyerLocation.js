/**
 * Server-side buyer location for tax purposes.
 *
 * The tax jurisdiction of a checkout must not be chosen by the client. A
 * request body field or a client-supplied `X-Forwarded-For` entry can name any
 * IP or country, including a zero-rate one, so neither is trusted here.
 *
 * Each trusted reverse proxy appends the address it received the connection
 * from to the right of `X-Forwarded-For`. With N trusted proxies in front of
 * the app, the entry N positions from the right was written by the outermost
 * trusted proxy and is the real client address; everything to its left was
 * supplied by the client and is ignored.
 *
 * TRUSTED_PROXY_HOPS sets N (default 1, a single load balancer or platform
 * edge). Set it to 0 when the app is reached directly, in which case no
 * forwarding header is trusted at all.
 */

const DEFAULT_TRUSTED_PROXY_HOPS = 1;
const MAX_TRUSTED_PROXY_HOPS = 10;

/**
 * Number of trusted reverse proxies in front of the app.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {number}
 */
export function getTrustedProxyHops(env = process.env) {
  const raw = env?.TRUSTED_PROXY_HOPS;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_TRUSTED_PROXY_HOPS;
  }
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0 || hops > MAX_TRUSTED_PROXY_HOPS) {
    return DEFAULT_TRUSTED_PROXY_HOPS;
  }
  return hops;
}

/**
 * The client IP as seen by the outermost trusted proxy, or null when it
 * cannot be established.
 *
 * @param {Headers | { get(name: string): string | null }} headers
 * @param {{ trustedProxyHops?: number }} [options]
 * @returns {string | null}
 */
export function getTrustedClientIp(headers, { trustedProxyHops = getTrustedProxyHops() } = {}) {
  if (!headers || trustedProxyHops <= 0) return null;

  const forwardedFor = headers.get('x-forwarded-for');
  if (!forwardedFor) return null;

  const hops = forwardedFor
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  // Fewer entries than trusted proxies means the request did not come through
  // the full proxy chain, so no entry can be attributed to a trusted hop.
  if (hops.length < trustedProxyHops) return null;

  return hops[hops.length - trustedProxyHops] || null;
}

/**
 * Normalise a client-claimed country to an upper-case ISO 3166-1 alpha-2
 * code, or null when it is absent or malformed. The result is only ever
 * recorded as a hint; it never selects the tax rate.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function normalizeClaimedCountry(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}
