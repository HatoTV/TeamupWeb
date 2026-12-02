// « Progression » tab of the LoL profile (`/api/lol/timelines`, `/api/lol/progression`).
//   - timelines: the page asks for the missing timelines of the role's games, 5 at a time, through the shared queue;
//     only an extract is kept (src/app/LeagueOfLegends/profile/progression/progression-calc.ts, extractTimeline),
//     permanently, in R2 `lol/t/{matchId}.json` (immutable once played; bucket lifecycle of the profiles).
//   - progression: computed on the server from the cached matches and extracts only (no Riot call except the list of
//     match ids), same formulas as the references (tools/lol-stats). Result cached per profile: (puuid, role, period,
//     queue, newest game, « Update » version); a partial result (games still missing) is never cached.

import { isValidMatchId } from '../../src/app/core/riot/riot-id.ts';
import { buildProgression, extractTimeline } from '../../src/app/LeagueOfLegends/profile/progression/progression-calc.ts';
import { LOL_ROLES, PROGRESSION_SETTINGS } from '../../src/app/LeagueOfLegends/profile/progression/role-stats.config.ts';
import { RiotError, riotGet } from './client.js';
import { json } from './http.js';
import { BadRequest, checkNotExcluded, platformOf, puuidOf, seasonRows } from './lol.js';

const QUEUES = { solo: 420, flex: 440 };
const IDS_TTL = 300;
const RESULT_TTL = 24 * 3600;
const BATCH = 5;
/** R2 reads in parallel. */
const PARALLEL = 25;

const timelineKey = (id) => `lol/t/${id}.json`;

async function readJson(env, key) {
  if (!env.PROFILES) return null;
  const o = await env.PROFILES.get(key);
  if (!o) return null;
  try {
    return await o.json();
  } catch {
    return null;
  }
}

/** Cached match and timeline extract of each id (null when absent), `PARALLEL` R2 reads at a time. */
async function loadCached(env, ids, withTimeline = true) {
  const out = [];
  for (let i = 0; i < ids.length; i += PARALLEL) {
    const chunk = ids.slice(i, i + PARALLEL);
    out.push(
      ...(await Promise.all(
        chunk.map(async (id) => {
          const [match, timeline] = await Promise.all([readJson(env, `lol/m/${id}.json`), withTimeline ? readJson(env, timelineKey(id)) : null]);
          return { id, match, timeline };
        })
      ))
    );
  }
  return out;
}

/**
 * GET /api/lol/timelines?region&ids=a,b,c (at most 5) → stores the extracts of the missing timelines.
 * Answer: { done, missing, retryAfter } (« busy »: the page waits Retry-After, then asks again).
 */
export async function timelines(env, params, ctx) {
  const platform = platformOf(params);
  const ids = (params.get('ids') ?? '').split(',').filter(isValidMatchId).slice(0, BATCH);
  const done = [];
  const missing = [];
  let busy = null;
  for (const id of ids) {
    try {
      if (env.PROFILES && (await env.PROFILES.head(timelineKey(id)))) {
        done.push(id);
        continue;
      }
      const raw = await riotGet(env, { host: platform.matches, path: `/lol/match/v5/matches/${id}/timeline`, method: 'timeline', ctx });
      const extract = extractTimeline(raw, id);
      if (!extract) {
        console.warn('timeline: unexpected shape', id);
        missing.push(id);
        continue;
      }
      if (env.PROFILES) {
        const write = env.PROFILES.put(timelineKey(id), JSON.stringify(extract), { httpMetadata: { contentType: 'application/json' } });
        ctx ? ctx.waitUntil(write) : await write;
      }
      done.push(id);
    } catch (e) {
      if (e instanceof RiotError && e.code === 'busy') {
        busy = e;
        missing.push(...ids.slice(ids.indexOf(id)));
        break;
      }
      missing.push(id);
    }
  }
  return json({ done, missing, retryAfter: busy?.retryAfter ?? null });
}

/** Ids of the period, newest first: the last 20 / 50 games of the queue, or the cached season (capped). */
async function periodIds(env, cache, platform, puuid, queue, period, rows, ctx) {
  if (period === 'season') return rows.map((r) => r.id).slice(0, PROGRESSION_SETTINGS.seasonGamesCap);
  const ids = await cache.getOrLoad(
    `lol/ids/${platform.id}/${puuid}/${queue}/n${period}`,
    IDS_TTL,
    () =>
      riotGet(env, {
        host: platform.matches,
        path: `/lol/match/v5/matches/by-puuid/${puuid}/ids?start=0&count=${period}&queue=${QUEUES[queue]}`,
        method: 'match-ids',
        ctx,
      }),
    ctx
  );
  return Array.isArray(ids) ? ids.filter(isValidMatchId) : [];
}

/**
 * GET /api/lol/progression?region&puuid&queue=solo|flex&period=20|50|season[&role=MIDDLE]
 * → ProgressionData (progression-calc.ts) + { queue, period, capped }. `missing` lists the matches and timelines the
 * page still has to fetch (/api/lol/matches, /api/lol/timelines) before asking again.
 */
export async function progression(env, cache, params, ctx) {
  const platform = platformOf(params);
  const puuid = puuidOf(params);
  await checkNotExcluded(puuid);
  const queue = params.get('queue') ?? 'solo';
  if (!(queue in QUEUES)) throw new BadRequest('queue');
  const periodParam = params.get('period') ?? '20';
  const period = periodParam === 'season' ? 'season' : Number(periodParam);
  if (period !== 'season' && period !== 20 && period !== 50) throw new BadRequest('period');
  const roleParam = params.get('role');
  if (roleParam && !LOL_ROLES.includes(roleParam)) throw new BadRequest('role');

  const { rows: allRows } = await seasonRows(env, platform, puuid);
  const rows = allRows.filter((r) => r.q === QUEUES[queue]).sort((a, b) => b.t - a.t);
  const ids = await periodIds(env, cache, platform, puuid, queue, period, rows, ctx);
  const version = (await cache.get(`lol/prog-ver/${platform.id}/${puuid}`))?.v ?? 0;
  const resultKey = `lol/prog/${platform.id}/${puuid}/${queue}/${period}/${roleParam ?? 'auto'}/${ids[0] ?? 'none'}/${ids.length}/${version}`;
  const hit = await cache.get(resultKey);
  if (hit) return json({ ...hit, cached: true });

  const periodGames = await loadCached(env, ids);
  // Role of the result first (requested, or the most played of the period), then its season games (lane opponents).
  const first = buildProgression({ puuid, period: periodGames, season: [], rows: [], role: roleParam, minMatchupGames: 1, sessionGapMs: 0 });
  const seasonIds = rows
    .filter((r) => r.r === first.role)
    .map((r) => r.id)
    .slice(0, PROGRESSION_SETTINGS.seasonGamesCap);
  const known = new Map(periodGames.map((g) => [g.id, g]));
  const seasonGames = [...periodGames.filter((g) => seasonIds.includes(g.id)), ...(await loadCached(env, seasonIds.filter((id) => !known.has(id))))];
  const data = buildProgression({
    puuid,
    period: periodGames,
    season: seasonGames,
    rows,
    role: first.role,
    minMatchupGames: PROGRESSION_SETTINGS.minMatchupGames,
    sessionGapMs: PROGRESSION_SETTINGS.sessionGapMs,
  });
  const capped = period === 'season' && rows.length > ids.length ? rows.length : null;
  const body = { queue, period, capped, ...data };
  if (!data.missing.matches.length && !data.missing.timelines.length) {
    const write = cache.put(resultKey, body, RESULT_TTL);
    ctx ? ctx.waitUntil(write) : await write;
  }
  return json(body);
}
