// Shared helpers of the profile endpoints: JSON answers, short-lived cache (Cache API), exclusion list, per-IP limit.

import { RiotError } from './client.js';
import { EXCLUDED_HASHES } from './exclusions.js';

export function json(body, status = 200, extra = {}) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      ...extra,
    },
  });
}

/** Error answer of an endpoint; `busy` carries Retry-After so that the page shows « update in progress ». */
export function errorResponse(error) {
  if (error instanceof RiotError) {
    const headers = error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {};
    return json({ error: error.code, retryAfter: error.retryAfter ?? null }, error.status, headers);
  }
  console.error('profile endpoint failed', error instanceof Error ? error.message : 'unknown error');
  return json({ error: 'unavailable' }, 503);
}

/**
 * Short-lived cache in the Cache API of the data centre (profile: minutes, live game: 30 s). Keys are paths on the
 * site's own host, never served to visitors (the Worker answers /__cache/* with 404 before any lookup).
 */
export class ShortCache {
  constructor(request) {
    this.origin = new URL(request.url).origin;
    this.cache = typeof caches !== 'undefined' ? caches.default : null;
  }

  url(key) {
    return `${this.origin}/__cache/${encodeURI(key)}`;
  }

  async get(key) {
    if (!this.cache) return null;
    const hit = await this.cache.match(this.url(key));
    return hit ? hit.json() : null;
  }

  async put(key, value, ttlSeconds) {
    if (!this.cache) return;
    await this.cache.put(
      this.url(key),
      new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${ttlSeconds}` } })
    );
  }

  async delete(key) {
    if (this.cache) await this.cache.delete(this.url(key));
  }

  /** Cached value, or `load()` stored for `ttlSeconds`. */
  async getOrLoad(key, ttlSeconds, load, ctx) {
    const hit = await this.get(key);
    if (hit !== null) return hit;
    const value = await load();
    const write = this.put(key, value, ttlSeconds);
    if (ctx) ctx.waitUntil(write);
    else await write;
    return value;
  }
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Exclusion list (deletion requests): SHA-256 of the PUUID or of the Riot ID key (`gamename#tag`, lower case, no
 * spaces) — the list itself names nobody. Add an entry with `node tools/profiles/exclude.mjs "Pseudo#TAG"`.
 */
export async function isExcluded({ puuid, riotIdKey }, list = EXCLUDED_HASHES) {
  if (!list.length) return false;
  const hashes = await Promise.all([puuid ? sha256(puuid) : null, riotIdKey ? sha256(riotIdKey) : null]);
  return hashes.some((h) => h && list.includes(h));
}

/** Per-IP limit of the profile endpoints (Workers rate limiting binding PROFILE_RATE); open when the binding is absent. */
export async function overIpLimit(request, env) {
  if (!env.PROFILE_RATE) return false;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await env.PROFILE_RATE.limit({ key: ip });
  return !success;
}
