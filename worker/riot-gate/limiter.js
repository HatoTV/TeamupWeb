// Pure rate-limit state of the Riot gate (one instance per routing host), tested in worker/test/riot.test.mjs.

/** Limits used until a Riot response has announced the key's own (development key values: the safest). */
const DEFAULT_LIMITS = [
  { limit: 20, seconds: 1 },
  { limit: 100, seconds: 120 },
];
/** Share of each window the site may fill (the collector stops at 80 %: tools/lol-stats APP_SHARE). */
const MARGIN = 0.96;
const MIN_WAIT_MS = 100;

/** "500:10,30000:600" → [{ limit: 500, seconds: 10 }, …]. */
export function parseLimits(header) {
  if (!header) return null;
  const out = [];
  for (const part of header.split(',')) {
    const [a, b] = part.split(':').map(Number);
    if (Number.isFinite(a) && Number.isFinite(b) && b > 0) out.push({ limit: a, seconds: b });
  }
  return out.length ? out : null;
}

export class RiotLimiter {
  constructor() {
    this.limits = DEFAULT_LIMITS;
    /** seconds → { count, at }: counters announced by the last Riot response. */
    this.observed = new Map();
    /** Timestamps (ms) of the calls granted, kept for the longest window. */
    this.grants = [];
    this.blockedUntil = 0;
    /** method → blocked until (ms). */
    this.methodBlocked = new Map();
  }

  usage(now, window) {
    const ms = window.seconds * 1000;
    const local = this.grants.filter((t) => t > now - ms).length;
    const seen = this.observed.get(window.seconds);
    if (!seen || seen.at <= now - ms) return local;
    return Math.max(local, seen.count + this.grants.filter((t) => t > seen.at).length);
  }

  /** Grants `cost` calls now, or tells how long to wait. */
  acquire(cost = 1, method = '', now = Date.now()) {
    const blocked = Math.max(this.blockedUntil, this.methodBlocked.get(method) ?? 0);
    if (blocked > now) return { ok: false, waitMs: blocked - now };
    const longest = Math.max(...this.limits.map((w) => w.seconds)) * 1000;
    this.grants = this.grants.filter((t) => t > now - longest);
    for (const window of this.limits) {
      if (this.usage(now, window) + cost > Math.floor(window.limit * MARGIN)) {
        const ms = window.seconds * 1000;
        const oldest = this.grants.find((t) => t > now - ms);
        return { ok: false, waitMs: Math.max(MIN_WAIT_MS, oldest ? oldest + ms - now : Math.min(ms, 1000)) };
      }
    }
    for (let i = 0; i < cost; i++) this.grants.push(now);
    return { ok: true };
  }

  /** Counters and 429s reported after each Riot response. */
  report({ appLimit, appCount, status, retryAfter, limitType, method }, now = Date.now()) {
    const limits = parseLimits(appLimit);
    if (limits) this.limits = limits;
    const counts = parseLimits(appCount);
    // "count:seconds" has the same shape as "limit:seconds".
    if (counts) for (const c of counts) this.observed.set(c.seconds, { count: c.limit, at: now });
    if (status === 429) {
      const until = now + Math.max(1, Number(retryAfter) || 1) * 1000;
      if (limitType === 'method' && method) this.methodBlocked.set(method, until);
      else this.blockedUntil = Math.max(this.blockedUntil, until);
    }
  }
}

