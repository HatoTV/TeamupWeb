// League of Legends profile endpoints (`/api/lol/*`). The browser only gets compact data; every Riot call goes
// through riotGet (key on the server, global queue). Caches:
//   - matches: permanent, R2 bucket PROFILES (private), `lol/m/{matchId}.json` (immutable once played);
//   - season rows of a searched player: R2 `lol/p/{platform}/{puuid}/{matchId}` (custom metadata, one per match);
//   - account, profile, match ids: minutes; live game: 30 s; timeline: 7 days (Cache API).
// Retention and deletion are described on the privacy page; the bucket has a lifecycle rule (docs/PROFILS.md).

import {
  isValidRiotId,
  isValidMatchId,
  isValidPuuid,
  parseRiotIdSlug,
  platformBySlug,
  riotIdKey,
} from '../../src/app/core/riot/riot-id.ts';
import { RiotError, riotGet } from './client.js';
import { ShortCache, errorResponse, isExcluded, json } from './http.js';
import { COMPACT_VERSION, compactLolMatch, ownerRow } from './lol-compact.js';
import { progression, timelines } from './lol-progression.js';

const ACCOUNT_TTL = 3600;
const PROFILE_TTL = 300;
const IDS_TTL = 300;
const LIVE_TTL = 30;
const MASTERY_TTL = 3600;
const LADDER_TTL = 600;
const TIMELINE_TTL = 7 * 24 * 3600;
/** « Update »: at most once every 2 minutes per profile. */
export const REFRESH_INTERVAL_S = 120;
const MATCH_BATCH = 5;
const PAGE_SIZE = 20;

/** Queue filter of the history → queueId of match-v5. */
export const LOL_QUEUES = { all: null, solo: 420, flex: 440, aram: 450 };
const RANKED_QUEUES = { solo: 'RANKED_SOLO_5x5', flex: 'RANKED_FLEX_SR' };
const APEX = ['CHALLENGER', 'GRANDMASTER', 'MASTER'];
const APEX_PATH = { CHALLENGER: 'challengerleagues', GRANDMASTER: 'grandmasterleagues', MASTER: 'masterleagues' };

export class BadRequest extends Error {}

export function platformOf(params) {
  const platform = platformBySlug(params.get('region'));
  if (!platform) throw new BadRequest('region');
  return platform;
}

export function puuidOf(params) {
  const puuid = params.get('puuid');
  if (!isValidPuuid(puuid)) throw new BadRequest('puuid');
  return puuid;
}

export async function checkNotExcluded(puuid, idKey) {
  if (await isExcluded({ puuid, riotIdKey: idKey })) throw new RiotError(410, 'excluded');
}

/** Riot ID → account (PUUID and the Riot ID with Riot's own case). */
export async function accountByRiotId(env, cache, platform, id, ctx) {
  const key = `account/${platform.account}/${riotIdKey(id)}`;
  return cache.getOrLoad(
    key,
    ACCOUNT_TTL,
    async () => {
      const a = await riotGet(env, {
        host: platform.account,
        path: `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(id.gameName)}/${encodeURIComponent(id.tagLine)}`,
        method: 'account-by-riot-id',
        ctx,
      });
      return { puuid: a.puuid, gameName: a.gameName ?? id.gameName, tagLine: a.tagLine ?? id.tagLine };
    },
    ctx
  );
}

function rankedEntry(entries, queueType) {
  const e = entries.find((x) => x.queueType === queueType);
  return e ? { tier: e.tier ?? null, rank: e.rank ?? null, lp: e.leaguePoints ?? 0, wins: e.wins ?? 0, losses: e.losses ?? 0 } : null;
}

async function liveGame(env, cache, platform, puuid, ctx) {
  return cache.getOrLoad(
    `lol/live/${platform.id}/${puuid}`,
    LIVE_TTL,
    async () => {
      try {
        const g = await riotGet(env, { host: platform.host, path: `/lol/spectator/v5/active-games/by-summoner/${puuid}`, method: 'spectator', ctx });
        return {
          inGame: true,
          gameId: g.gameId,
          queue: g.gameQueueConfigId ?? null,
          mode: g.gameMode ?? null,
          start: g.gameStartTime || null,
          bans: (g.bannedChampions ?? []).map((b) => ({ champ: b.championId, team: b.teamId })),
          players: (g.participants ?? []).map((p) => ({
            puuid: p.puuid ?? null,
            riotId: p.riotId ?? null,
            team: p.teamId,
            champ: p.championId,
            spells: [p.spell1Id, p.spell2Id],
            perks: p.perks ? { ids: p.perks.perkIds ?? [], primary: p.perks.perkStyle ?? 0, sub: p.perks.perkSubStyle ?? 0 } : null,
            bot: !!p.bot,
          })),
        };
      } catch (e) {
        if (e instanceof RiotError && e.code === 'not-found') return { inGame: false };
        throw e;
      }
    },
    ctx
  );
}

/** GET /api/lol/profile?region=euw&id=Pseudo-TAG[&refresh=1] */
async function profile(env, cache, params, ctx) {
  const platform = platformOf(params);
  const id = parseRiotIdSlug(params.get('id') ?? '');
  if (!id) throw new BadRequest('id');
  if (await isExcluded({ riotIdKey: riotIdKey(id) })) throw new RiotError(410, 'excluded');
  const account = await accountByRiotId(env, cache, platform, id, ctx);
  await checkNotExcluded(account.puuid, riotIdKey({ gameName: account.gameName, tagLine: account.tagLine }));

  const profileKey = `lol/profile/${platform.id}/${account.puuid}`;
  const refreshKey = `lol/refresh/${platform.id}/${account.puuid}`;
  if (params.get('refresh') === '1') {
    const last = await cache.get(refreshKey);
    const wait = last ? Math.ceil((last.at + REFRESH_INTERVAL_S * 1000 - Date.now()) / 1000) : 0;
    if (wait > 0) return json({ error: 'too-soon', retryAfter: wait }, 429, { 'Retry-After': String(wait) });
    await Promise.all([
      cache.delete(profileKey),
      cache.delete(`lol/live/${platform.id}/${account.puuid}`),
      ...Object.keys(LOL_QUEUES).map((q) => cache.delete(`lol/ids/${platform.id}/${account.puuid}/${q}/0`)),
      ...['solo', 'flex'].flatMap((q) => [20, 50].map((n) => cache.delete(`lol/ids/${platform.id}/${account.puuid}/${q}/n${n}`))),
    ]);
    await cache.put(refreshKey, { at: Date.now() }, REFRESH_INTERVAL_S);
    // « Update » also invalidates the Progression results of this profile (their key carries this version).
    await cache.put(`lol/prog-ver/${platform.id}/${account.puuid}`, { v: Date.now() }, 30 * 24 * 3600);
  }

  const data = await cache.getOrLoad(
    profileKey,
    PROFILE_TTL,
    async () => {
      const [summoner, entries] = await Promise.all([
        riotGet(env, { host: platform.host, path: `/lol/summoner/v4/summoners/by-puuid/${account.puuid}`, method: 'summoner', ctx }),
        riotGet(env, { host: platform.host, path: `/lol/league/v4/entries/by-puuid/${account.puuid}`, method: 'league-entries', ctx }),
      ]);
      return {
        summoner: { level: summoner.summonerLevel ?? 0, icon: summoner.profileIconId ?? 0 },
        ranked: { solo: rankedEntry(entries, RANKED_QUEUES.solo), flex: rankedEntry(entries, RANKED_QUEUES.flex) },
        updatedAt: Date.now(),
      };
    },
    ctx
  );
  const live = await liveGame(env, cache, platform, account.puuid, ctx).catch(() => ({ inGame: false }));
  const lastRefresh = await cache.get(refreshKey);
  return json({
    region: platform.slug,
    platform: platform.id,
    account,
    ...data,
    live: live.inGame ? { start: live.start, queue: live.queue } : null,
    refreshAvailableAt: lastRefresh ? lastRefresh.at + REFRESH_INTERVAL_S * 1000 : data.updatedAt,
  });
}

/** GET /api/lol/match-ids?region&puuid&queue=all|solo|flex|aram&start=0 → 20 ids, newest first. */
async function matchIds(env, cache, params, ctx) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  await checkNotExcluded(puuid);
  const queue = params.get('queue') ?? 'all';
  if (!(queue in LOL_QUEUES)) throw new BadRequest('queue');
  const start = Math.max(0, Math.min(980, Number(params.get('start')) || 0));
  const q = LOL_QUEUES[queue];
  const ids = await cache.getOrLoad(
    `lol/ids/${platform.id}/${puuid}/${queue}/${start}`,
    IDS_TTL,
    () =>
      riotGet(env, {
        host: platform.matches,
        path: `/lol/match/v5/matches/by-puuid/${puuid}/ids?start=${start}&count=${PAGE_SIZE}${q ? `&queue=${q}` : ''}`,
        method: 'match-ids',
        ctx,
      }),
    ctx
  );
  return json({ ids: Array.isArray(ids) ? ids.filter(isValidMatchId) : [] });
}

/** Compact match from R2, or from Riot (then stored). A match stored in an older compact format is fetched again once. */
export async function loadMatch(env, platform, matchId, ctx) {
  const key = `lol/m/${matchId}.json`;
  const stored = env.PROFILES ? await env.PROFILES.get(key) : null;
  if (stored) {
    const m = await stored.json();
    if ((m.cv ?? 1) >= COMPACT_VERSION) return m;
  }
  const dto = await riotGet(env, { host: platform.matches, path: `/lol/match/v5/matches/${matchId}`, method: 'match', ctx });
  const match = compactLolMatch(dto);
  if (!match) {
    console.warn('match-v5: unexpected shape', matchId);
    return null;
  }
  if (env.PROFILES) {
    const write = env.PROFILES.put(key, JSON.stringify(match), { httpMetadata: { contentType: 'application/json' } });
    ctx ? ctx.waitUntil(write) : await write;
  }
  return match;
}

/** GET /api/lol/matches?region&puuid&ids=a,b,c (at most 5) → compact matches; stores the owner's season rows. */
async function matches(env, params, ctx) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  await checkNotExcluded(puuid);
  const ids = (params.get('ids') ?? '').split(',').filter(isValidMatchId).slice(0, MATCH_BATCH);
  const out = [];
  const missing = [];
  let busy = null;
  for (const id of ids) {
    try {
      const m = await loadMatch(env, platform, id, ctx);
      if (!m) {
        missing.push(id);
        continue;
      }
      out.push(m);
      const row = ownerRow(m, puuid);
      if (row && env.PROFILES) {
        const write = env.PROFILES.put(`lol/p/${platform.id}/${puuid}/${id}`, '', { customMetadata: { r: JSON.stringify(row) } });
        ctx ? ctx.waitUntil(write) : await write;
      }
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

/** GET /api/lol/season?region&puuid → the owner's rows of every cached match of the current season. */
async function season(env, params) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  await checkNotExcluded(puuid);
  return json(await seasonRows(env, platform, puuid));
}

/** The owner's rows of the cached matches of the current season (major game version of the newest game). */
export async function seasonRows(env, platform, puuid) {
  const rows = [];
  if (env.PROFILES) {
    let cursor;
    for (let page = 0; page < 5; page++) {
      const list = await env.PROFILES.list({ prefix: `lol/p/${platform.id}/${puuid}/`, include: ['customMetadata'], limit: 1000, cursor });
      for (const o of list.objects) {
        try {
          if (o.customMetadata?.r) rows.push(JSON.parse(o.customMetadata.r));
        } catch {
          // ignored row
        }
      }
      if (!list.truncated) break;
      cursor = list.cursor;
    }
  }
  // Season = major game version of the newest game (26.x for 2026).
  const major = rows.reduce((m, r) => Math.max(m, Number(String(r.v).split('.')[0]) || 0), 0);
  return { season: major || null, rows: rows.filter((r) => Number(String(r.v).split('.')[0]) === major) };
}

/** GET /api/lol/masteries?region&puuid */
async function masteries(env, cache, params, ctx) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  await checkNotExcluded(puuid);
  const list = await cache.getOrLoad(
    `lol/mastery/${platform.id}/${puuid}`,
    MASTERY_TTL,
    async () => {
      const all = await riotGet(env, { host: platform.host, path: `/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuid}`, method: 'mastery', ctx });
      return all.map((m) => ({ champ: m.championId, level: m.championLevel, points: m.championPoints, last: m.lastPlayTime }));
    },
    ctx
  );
  return json({ masteries: list });
}

/** GET /api/lol/live?region&puuid → current game with the rank of the 10 players, or { inGame: false }. */
async function live(env, cache, params, ctx) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  await checkNotExcluded(puuid);
  const game = await liveGame(env, cache, platform, puuid, ctx);
  if (!game.inGame) return json(game);
  const ranks = await cache.getOrLoad(
    `lol/live-ranks/${platform.id}/${game.gameId}`,
    LIVE_TTL * 20,
    async () => {
      const out = {};
      await Promise.all(
        game.players
          .filter((p) => isValidPuuid(p.puuid))
          .map(async (p) => {
            try {
              const entries = await riotGet(env, { host: platform.host, path: `/lol/league/v4/entries/by-puuid/${p.puuid}`, method: 'league-entries', ctx });
              out[p.puuid] = rankedEntry(entries, RANKED_QUEUES.solo);
            } catch {
              out[p.puuid] = null;
            }
          })
      );
      return out;
    },
    ctx
  );
  return json({ ...game, players: game.players.map((p) => ({ ...p, rank: (p.puuid && ranks[p.puuid]) ?? null })) });
}

/** GET /api/lol/ladder?region&queue=solo|flex&tier=MASTER&puuid → { position } (Master and above only). */
async function ladder(env, cache, params, ctx) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  const queue = RANKED_QUEUES[params.get('queue') ?? 'solo'];
  const tier = params.get('tier') ?? '';
  if (!queue || !APEX.includes(tier)) throw new BadRequest('tier');
  const sorted = async (t) =>
    cache.getOrLoad(
      `lol/ladder/${platform.id}/${queue}/${t}`,
      LADDER_TTL,
      async () => {
        const list = await riotGet(env, { host: platform.host, path: `/lol/league/v4/${APEX_PATH[t]}/by-queue/${queue}`, method: `ladder-${t}`, ctx });
        return (list.entries ?? [])
          .sort((a, b) => b.leaguePoints - a.leaguePoints || b.wins - a.wins)
          .map((e) => e.puuid);
      },
      ctx
    );
  let above = 0;
  for (const t of APEX) {
    const list = await sorted(t);
    if (t === tier) {
      const i = list.indexOf(puuid);
      return json({ position: i >= 0 ? above + i + 1 : null });
    }
    above += list.length;
  }
  return json({ position: null });
}

/** GET /api/lol/timeline?region&id → match-v5 timeline, passed through (parsed by the page when a tab needs it). */
async function timeline(env, cache, params, ctx) {
  const platform = platformOf(params);
  const id = params.get('id');
  if (!isValidMatchId(id)) throw new BadRequest('id');
  const key = cache.url(`lol/timeline/${id}`);
  const hit = cache.cache ? await cache.cache.match(key) : null;
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  const res = await riotGet(env, { host: platform.matches, path: `/lol/match/v5/matches/${id}/timeline`, method: 'timeline', ctx, raw: true });
  const body = await res.arrayBuffer();
  if (cache.cache) {
    const put = cache.cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${TIMELINE_TTL}` } }));
    ctx.waitUntil(put);
  }
  return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/**
 * GET /api/lol/suggest?region=euw&q=Pseudo → accounts whose Riot ID is the typed name with the region's default tag
 * (or the region's code), verified with account-v1 (Riot has no search by partial name). Cached 1 h, misses too.
 */
async function suggest(env, cache, params, ctx) {
  const platform = platformOf(params);
  const q = (params.get('q') ?? '').trim().replace(/\s+/g, ' ');
  const tags = [...new Set([platform.defaultTag, platform.slug.toUpperCase()])];
  const players = [];
  for (const tagLine of tags) {
    const id = { gameName: q, tagLine };
    if (!isValidRiotId(id)) continue;
    const found = await cache.getOrLoad(
      `lol/suggest/${platform.account}/${riotIdKey(id)}`,
      3600,
      async () => {
        try {
          return await accountByRiotId(env, cache, platform, id, ctx);
        } catch (e) {
          if (e instanceof RiotError && e.code === 'not-found') return { none: true };
          throw e;
        }
      },
      ctx
    );
    if (found && !found.none && !(await isExcluded({ puuid: found.puuid, riotIdKey: riotIdKey(found) }))) {
      players.push({ gameName: found.gameName, tagLine: found.tagLine });
    }
  }
  return json({ players });
}

const ROUTES = {
  suggest: (env, cache, params, ctx) => suggest(env, cache, params, ctx),
  profile: (env, cache, params, ctx) => profile(env, cache, params, ctx),
  'match-ids': (env, cache, params, ctx) => matchIds(env, cache, params, ctx),
  matches: (env, cache, params, ctx) => matches(env, params, ctx),
  season: (env, cache, params) => season(env, params),
  masteries: (env, cache, params, ctx) => masteries(env, cache, params, ctx),
  live: (env, cache, params, ctx) => live(env, cache, params, ctx),
  ladder: (env, cache, params, ctx) => ladder(env, cache, params, ctx),
  timeline: (env, cache, params, ctx) => timeline(env, cache, params, ctx),
  timelines: (env, cache, params, ctx) => timelines(env, params, ctx),
  progression: (env, cache, params, ctx) => progression(env, cache, params, ctx),
};

/** `/api/lol/{endpoint}` */
export async function handleLol(request, env, ctx, endpoint) {
  const route = ROUTES[endpoint];
  if (!route) return json({ error: 'not-found' }, 404);
  const params = new URL(request.url).searchParams;
  try {
    return await route(env, new ShortCache(request), params, ctx);
  } catch (e) {
    if (e instanceof BadRequest) return json({ error: 'bad-request', field: e.message }, 400);
    return errorResponse(e);
  }
}
