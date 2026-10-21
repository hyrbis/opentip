/**
 * Fixed-window counter per key, in process memory. Enough to stop a loop from one
 * client; a shared store (Redis, Postgres) is needed once several instances run.
 */
export interface RateLimit {
  windowMs: number;
  max: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const SWEEP_EVERY = 1000;
let sinceSweep = 0;

/** Returns true when the call is allowed and counts it. */
export function allow(key: string, limit: RateLimit, now = Date.now()): boolean {
  if (++sinceSweep >= SWEEP_EVERY) {
    sinceSweep = 0;
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + limit.windowMs });
    return true;
  }
  if (bucket.count >= limit.max) return false;
  bucket.count += 1;
  return true;
}

/** Client address from the proxy headers Vercel and most hosts set, else "unknown". */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "unknown";
}
