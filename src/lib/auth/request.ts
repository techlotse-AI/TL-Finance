/**
 * Client address resolution. `X-Forwarded-For` is only as trustworthy as the
 * hop that wrote it: the left-most entries are whatever the client sent, and
 * only the entries appended by our own reverse proxies are real. So the
 * address is read `TRUSTED_PROXY_HOPS` positions from the right (default 1:
 * a single reverse proxy in front of the app, which is the supported
 * deployment). With 0 trusted hops the header is entirely client-controlled
 * and is ignored.
 *
 * The result feeds IP rate limits and the hashed audit IP, so a forgeable
 * value here would let a client mint unlimited rate-limit buckets.
 */
export function trustedProxyHops(env: Record<string, string | undefined> = process.env): number {
  const raw = env.TRUSTED_PROXY_HOPS;
  if (raw === undefined || raw === "") return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 16 ? parsed : 1;
}

export function requestIp(request: Request): string | null {
  const hops = trustedProxyHops();
  if (hops === 0) return null;
  const chain = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (chain.length === 0) return null;
  // Fewer entries than trusted hops means the request did not traverse the
  // whole proxy chain; the oldest entry is then the best available answer.
  const address = chain[Math.max(0, chain.length - hops)];
  return address.length <= 64 ? address : null;
}
