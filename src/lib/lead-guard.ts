// Abuse limits for the public lead endpoint.
//
// /api/lead sends a confirmation email from info@boxit.pk to whatever address
// is submitted, so without limits anyone could use it to mail strangers from
// our domain — enough to get the domain blocklisted. These limits are kept in
// memory: the app runs as a single pm2 process, and a restart only resets them.

type Window = { count: number; resetAt: number };

const perIp = new Map<string, Window>();
const perRecipient = new Map<string, Window>();
let confirmations: Window = { count: 0, resetAt: 0 };

const IP_LIMIT = 5; // lead submissions per IP…
const IP_WINDOW_MS = 10 * 60 * 1000; // …per 10 minutes
const RECIPIENT_LIMIT = 2; // confirmation emails to one address…
const RECIPIENT_WINDOW_MS = 24 * 60 * 60 * 1000; // …per day
const CONFIRM_LIMIT = 60; // confirmation emails in total…
const CONFIRM_WINDOW_MS = 60 * 60 * 1000; // …per hour

function hit(map: Map<string, Window>, key: string, limit: number, windowMs: number) {
  const now = Date.now();
  // Keep the maps from growing without bound under a flood of unique keys.
  if (map.size > 10_000) {
    for (const [k, w] of map) if (w.resetAt <= now) map.delete(k);
    if (map.size > 10_000) map.clear();
  }
  const w = map.get(key);
  if (!w || w.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  w.count += 1;
  return w.count <= limit;
}

const buckets = new Map<string, Map<string, Window>>();

/**
 * General-purpose limiter: true while `key` has made at most `limit` calls to
 * `bucket` in the current window. Used by checkout and admin login.
 */
export function rateLimit(bucket: string, key: string, limit: number, windowMs: number): boolean {
  let map = buckets.get(bucket);
  if (!map) buckets.set(bucket, (map = new Map()));
  return hit(map, key, limit, windowMs);
}

/** Like rateLimit, but only looks: true while `key` is still under `limit`. */
export function underLimit(bucket: string, key: string, limit: number): boolean {
  const w = buckets.get(bucket)?.get(key);
  return !w || w.resetAt <= Date.now() || w.count < limit;
}

/** The visitor's IP: Cloudflare's header first, then nginx's. */
export function clientIp(request: Request): string {
  const h = request.headers;
  return (
    h.get("cf-connecting-ip") ||
    h.get("x-real-ip") ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** False once this IP has sent too many leads recently. */
export function allowSubmission(ip: string): boolean {
  return hit(perIp, ip, IP_LIMIT, IP_WINDOW_MS);
}

/** False when a confirmation to this address would exceed the per-address or site-wide cap. */
export function allowConfirmation(email: string): boolean {
  if (!hit(perRecipient, email.toLowerCase(), RECIPIENT_LIMIT, RECIPIENT_WINDOW_MS)) return false;
  const now = Date.now();
  if (confirmations.resetAt <= now) confirmations = { count: 0, resetAt: now + CONFIRM_WINDOW_MS };
  confirmations.count += 1;
  return confirmations.count <= CONFIRM_LIMIT;
}

/**
 * Same-site check. Browsers always send Origin on a fetch() POST, so a request
 * without one, or from another site, did not come from our own forms.
 */
export function sameOrigin(request: Request, siteUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = new Set([new URL(siteUrl).host, `www.${new URL(siteUrl).host}`]);
  const reqHost = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (reqHost) allowed.add(reqHost);
  return allowed.has(host);
}

/** Trim a submitted string and cap its length. */
export function clip(v: unknown, max = 500): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return s ? s.slice(0, max) : undefined;
}
