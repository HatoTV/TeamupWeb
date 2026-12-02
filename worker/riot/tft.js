// TFT profile endpoints (`/api/tft/*`). Nothing is asked from Riot unless TFT_RIOT_API_ENABLED=true (answer
// 503 `disabled` otherwise). Same caches and limits as the LoL profile (worker/riot/lol.js).

import { isValidMatchId, isValidPuuid, parseRiotIdSlug, platformBySlug, riotIdKey } from '../../src/app/core/riot/riot-id.ts';
import { RiotError } from './client.js';
import { ShortCache, errorResponse, isExcluded, json } from './http.js';
import { REFRESH_INTERVAL_S } from './lol.js';
import { tftEnabled, tftSource } from './tft-source.js';

const PROFILE_TTL = 300;
const IDS_TTL = 300;
const LIVE_TTL = 30;
const LADDER_TTL = 600;
const MATCH_BATCH = 5;
const PAGE_SIZE = 20;
const APEX = ['CHALLENGER', 'GRANDMASTER', 'MASTER'];
const QUEUE_TYPES = { RANKED_TFT: 'ranked', RANKED_TFT_DOUBLE_UP: 'double_up', RANKED_TFT_TURBO: 'hyper_roll' };

class BadRequest extends Error {}

const platformOf = (params) => {
  const p = platformBySlug(params.get('region'));
  if (!p) throw new BadRequest('region');
  return p;
};
const puuidOf = (params) => {
  const p = params.get('puuid');
  if (!isValidPuuid(p)) throw new BadRequest('puuid');
  return p;
};

/** `16.23` from a game version (`Linux Version 16.23.725.2938 …`). */
export function patchOf(version) {
  const m = /Version (\d+)\.(\d+)\./.exec(version ?? '') ?? /\b(\d+)\.(\d+)\.\d+/.exec(version ?? '');
  return m ? `${Number(m[1])}.${Number(m[2])}` : '';
}

/** Compact TFT match: only what the profile shows (the raw JSON is never stored). */
export function compactTftMatch(dto) {
  const info = dto?.info;
  if (!info || !Array.isArray(info.participants)) return null;
  return {
    id: dto.metadata.match_id,
    queue: info.queue_id,
    start: info.game_datetime,
    duration: Math.round(info.game_length ?? 0),
    patch: patchOf(info.game_version),
    set: info.tft_set_number,
    players: info.participants.map((p) => ({
      puuid: p.puuid,
      name: p.riotIdGameName ?? '',
      tag: p.riotIdTagline ?? '',
      placement: p.placement,
      level: p.level,
      lastRound: p.last_round ?? 0,
      partner: p.partner_group_id ?? null,
      augments: Array.isArray(p.augments) ? p.augments : [],
      traits: p.traits.map((t) => [t.name, t.num_units, t.style ?? 0]),
      units: p.units.map((u) => [u.character_id, Math.max(1, Math.min(3, u.tier || 1)), (u.itemNames ?? []).slice(0, 3)]),
    })),
  };
}

function entryOf(e) {
  return e
    ? { tier: e.tier ?? null, rank: e.rank ?? null, lp: e.leaguePoints ?? 0, wins: e.wins ?? 0, losses: e.losses ?? 0, ratedTier: e.ratedTier ?? null, rating: e.ratedRating ?? null }
    : null;
}

async function position(source, cache, platform, entry, puuid, ctx) {
  if (!entry?.tier || !APEX.includes(entry.tier)) return null;
  let above = 0;
  for (const tier of APEX) {
    const list = await cache.getOrLoad(
      `tft/ladder/${source.kind}/${platform.id}/${tier}`,
      LADDER_TTL,
      async () => ((await source.apexLeague(platform, tier, 'ranked'))?.entries ?? []).sort((a, b) => b.leaguePoints - a.leaguePoints || b.wins - a.wins).map((e) => e.puuid),
      ctx
    );
    if (tier === entry.tier) {
      const i = list.indexOf(puuid);
      return i >= 0 ? above + i + 1 : null;
    }
    above += list.length;
  }
  return null;
}

async function profile(env, cache, params, ctx, source) {
  const platform = platformOf(params);
  const id = parseRiotIdSlug(params.get('id') ?? '');
  if (!id) throw new BadRequest('id');
  if (await isExcluded({ riotIdKey: riotIdKey(id) })) throw new RiotError(410, 'excluded');
  const account = await cache.getOrLoad(
    `tft/account/${source.kind}/${platform.account}/${riotIdKey(id)}`,
    3600,
    async () => {
      const a = await source.account(platform, id.gameName, id.tagLine);
      return { puuid: a.puuid, gameName: a.gameName ?? id.gameName, tagLine: a.tagLine ?? id.tagLine };
    },
    ctx
  );
  if (await isExcluded({ puuid: account.puuid })) throw new RiotError(410, 'excluded');

  const key = `tft/profile/${source.kind}/${platform.id}/${account.puuid}`;
  const refreshKey = `tft/refresh/${platform.id}/${account.puuid}`;
  if (params.get('refresh') === '1') {
    const last = await cache.get(refreshKey);
    const wait = last ? Math.ceil((last.at + REFRESH_INTERVAL_S * 1000 - Date.now()) / 1000) : 0;
    if (wait > 0) return json({ error: 'too-soon', retryAfter: wait }, 429, { 'Retry-After': String(wait) });
    await Promise.all([cache.delete(key), cache.delete(`tft/ids/${source.kind}/${platform.id}/${account.puuid}/0`), cache.delete(`tft/live/${source.kind}/${platform.id}/${account.puuid}`)]);
    await cache.put(refreshKey, { at: Date.now() }, REFRESH_INTERVAL_S);
  }
  const data = await cache.getOrLoad(
    key,
    PROFILE_TTL,
    async () => {
      const [summoner, entries] = await Promise.all([source.summoner(platform, account.puuid), source.leagueByPuuid(platform, account.puuid)]);
      const byQueue = Object.fromEntries(Object.entries(QUEUE_TYPES).map(([type, q]) => [q, entryOf(entries.find((e) => e.queueType === type))]));
      return { summoner: { level: summoner?.summonerLevel ?? 0, icon: summoner?.profileIconId ?? 0 }, ranked: byQueue, updatedAt: Date.now() };
    },
    ctx
  );
  const pos = await position(source, cache, platform, data.ranked.ranked, account.puuid, ctx).catch(() => null);
  const live = await cache
    .getOrLoad(
      `tft/live/${source.kind}/${platform.id}/${account.puuid}`,
      LIVE_TTL,
      async () => {
        const g = await source.activeGame(platform, account.puuid);
        return g ? { start: g.gameStartTime || null, queue: g.gameQueueConfigId ?? null } : { none: true };
      },
      ctx
    )
    .catch(() => ({ none: true }));
  const lastRefresh = await cache.get(refreshKey);
  return json({
    region: platform.slug,
    platform: platform.id,
    account,
    ...data,
    position: pos,
    live: live.none ? null : live,
    refreshAvailableAt: lastRefresh ? lastRefresh.at + REFRESH_INTERVAL_S * 1000 : data.updatedAt,
    testData: source.kind === 'fixtures',
  });
}

async function matchIds(env, cache, params, ctx, source) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  if (await isExcluded({ puuid })) throw new RiotError(410, 'excluded');
  const start = Math.max(0, Math.min(980, Number(params.get('start')) || 0));
  const ids = await cache.getOrLoad(`tft/ids/${source.kind}/${platform.id}/${puuid}/${start}`, IDS_TTL, () => source.matchIds(platform, puuid, start, PAGE_SIZE), ctx);
  return json({ ids: ids.filter((id) => isValidMatchId(id)) });
}

async function matches(env, cache, params, ctx, source) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  if (await isExcluded({ puuid })) throw new RiotError(410, 'excluded');
  const ids = (params.get('ids') ?? '').split(',').filter(isValidMatchId).slice(0, MATCH_BATCH);
  const out = [];
  const missing = [];
  let busy = null;
  for (const id of ids) {
    try {
      const key = `tft/m/${id}.json`;
      const stored = source.kind === 'riot' && env.PROFILES ? await env.PROFILES.get(key) : null;
      let m = stored ? await stored.json() : null;
      if (!m) {
        m = compactTftMatch(await source.match(platform, id));
        if (m && source.kind === 'riot' && env.PROFILES) ctx.waitUntil(env.PROFILES.put(key, JSON.stringify(m), { httpMetadata: { contentType: 'application/json' } }));
      }
      if (m) out.push(m);
      else missing.push(id);
    } catch (e) {
      if (e instanceof RiotError && e.code === 'busy') {
        busy = e;
        missing.push(...ids.slice(ids.indexOf(id)));
        break;
      }
      missing.push(id);
    }
  }
  return json({ matches: out, missing, retryAfter: busy?.retryAfter ?? null });
}

const ROUTES = { profile, 'match-ids': matchIds, matches };

/** `/api/tft/{endpoint}` */
export async function handleTft(request, env, ctx, endpoint) {
  const route = ROUTES[endpoint];
  if (!route) return json({ error: 'not-found' }, 404);
  if (!tftEnabled(env)) return json({ error: 'disabled' }, 503);
  const params = new URL(request.url).searchParams;
  try {
    return await route(env, new ShortCache(request), params, ctx, tftSource(env, ctx, request));
  } catch (e) {
    if (e instanceof BadRequest) return json({ error: 'bad-request', field: e.message }, 400);
    return errorResponse(e);
  }
}
