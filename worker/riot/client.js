// Riot API client of the site Worker: key from the Worker secret (never sent to the browser or logged), every call
// through the global queue (worker/riot-gate, binding RIOT_GATE), 429 handled with Retry-After.

/** Longest wait for a slot in the queue before answering « update in progress ». */
const MAX_QUEUE_WAIT_MS = 2500;
/** A 429 with a Retry-After up to this many seconds is waited for once, then the call is retried. */
const MAX_RETRY_AFTER_S = 3;

export class RiotError extends Error {
  /**
   * @param {number} status HTTP status to answer (404 not found, 429 busy, 503 unavailable…)
   * @param {string} code 'not-found' | 'busy' | 'unavailable' | 'forbidden' | 'no-key' | 'disabled'
   * @param {number} [retryAfter] seconds
   */
  constructor(status, code, retryAfter) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function gateOf(env, host) {
  if (!env.RIOT_GATE) return null;
  return env.RIOT_GATE.get(env.RIOT_GATE.idFromName(host));
}

/**
 * GET `https://{host}.api.riotgames.com{path}` → parsed JSON.
 * @param {object} env Worker env
 * @param {{ host: string, path: string, method: string, key?: string, ctx?: ExecutionContext, fetcher?: typeof fetch, raw?: boolean }} call
 *   `method`: name of the Riot method (its own rate limit), `key`: API key to use (default RIOT_API_KEY),
 *   `raw`: return the Response itself (large bodies passed through without parsing).
 */
export async function riotGet(env, { host, path, method, key, ctx, fetcher = fetch, raw = false }) {
  const token = key ?? env.RIOT_API_KEY;
  if (!token) throw new RiotError(503, 'no-key');
  const gate = gateOf(env, host);
  let waited = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (gate) {
      for (;;) {
        const slot = await gate.acquire(1, method);
        if (slot.ok) break;
        if (waited + slot.waitMs > MAX_QUEUE_WAIT_MS) throw new RiotError(429, 'busy', Math.ceil(slot.waitMs / 1000));
        await sleep(slot.waitMs);
        waited += slot.waitMs;
      }
    }
    let res;
    try {
      res = await fetcher(`https://${host}.api.riotgames.com${path}`, { headers: { 'X-Riot-Token': token } });
    } catch {
      throw new RiotError(503, 'unavailable');
    }
    const retryAfter = Number(res.headers.get('Retry-After')) || 1;
    if (gate) {
      const report = gate.report({
        appLimit: res.headers.get('X-App-Rate-Limit'),
        appCount: res.headers.get('X-App-Rate-Limit-Count'),
        status: res.status,
        retryAfter,
        limitType: res.headers.get('X-Rate-Limit-Type'),
        method,
      });
      if (ctx) ctx.waitUntil(report);
      else await report;
    }
    if (res.ok) return raw ? res : res.json();
    if (res.status === 404) throw new RiotError(404, 'not-found');
    if (res.status === 429) {
      if (attempt === 0 && retryAfter <= MAX_RETRY_AFTER_S) {
        await sleep(retryAfter * 1000);
        continue;
      }
      throw new RiotError(429, 'busy', retryAfter);
    }
    // 401/403: key without access to this API (TFT before Riot's approval) or Riot's firewall.
    if (res.status === 401 || res.status === 403) throw new RiotError(503, 'forbidden');
    throw new RiotError(503, 'unavailable');
  }
  throw new RiotError(429, 'busy', 1);
}
