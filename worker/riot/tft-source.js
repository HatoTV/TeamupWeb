// TFT data sources of the Worker (same contract as tools/tft-stats/src/source/source.ts, TftDataSource):
//   - RiotTftSource: Riot API through riotGet (key RIOT_API_KEY_TFT, else RIOT_API_KEY; global queue);
//   - FixtureTftSource: test files served with the preview build (/data/tft/fixtures/riot/…, never in production).
// Responses are checked before use (shape of the official DTOs); an invalid one is logged and ignored.

import { RiotError, riotGet } from './client.js';

const LEAGUE_QUEUE = { ranked: 'RANKED_TFT', double_up: 'RANKED_TFT_DOUBLE_UP' };

/** Minimal checks of the official DTOs (the collector validates them fully with zod). */
export const isTftMatch = (m) =>
  !!m &&
  typeof m.metadata?.match_id === 'string' &&
  typeof m.info?.queue_id === 'number' &&
  Array.isArray(m.info?.participants) &&
  m.info.participants.every((p) => typeof p.puuid === 'string' && typeof p.placement === 'number' && Array.isArray(p.units) && Array.isArray(p.traits));
const isLeagueList = (l) => !!l && Array.isArray(l.entries) && l.entries.every((e) => typeof e.puuid === 'string' && typeof e.leaguePoints === 'number');
const isEntries = (l) => Array.isArray(l) && l.every((e) => typeof e.queueType === 'string');

function checked(value, test, what) {
  if (test(value)) return value;
  console.warn(`ignored ${what}: unexpected shape`);
  return null;
}

export class RiotTftSource {
  constructor(env, ctx) {
    this.env = env;
    this.ctx = ctx;
    this.key = env.RIOT_API_KEY_TFT || env.RIOT_API_KEY;
    this.kind = 'riot';
  }

  get(host, path, method) {
    return riotGet(this.env, { host, path, method, key: this.key, ctx: this.ctx });
  }

  async apexLeague(platform, tier, queue = 'ranked') {
    const path = tier.toLowerCase();
    return checked(await this.get(platform.host, `/tft/league/v1/${path}?queue=${LEAGUE_QUEUE[queue]}`, `tft-league-${path}`), isLeagueList, `${tier} league`);
  }

  async matchIds(platform, puuid, start, count) {
    const ids = await this.get(platform.matches, `/tft/match/v1/matches/by-puuid/${puuid}/ids?start=${start}&count=${count}`, 'tft-match-ids');
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  }

  async match(platform, id) {
    return checked(await this.get(platform.matches, `/tft/match/v1/matches/${id}`, 'tft-match'), isTftMatch, `match ${id}`);
  }

  async account(platform, gameName, tagLine) {
    return this.get(platform.account, `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`, 'account-by-riot-id');
  }

  async summoner(platform, puuid) {
    return this.get(platform.host, `/tft/summoner/v1/summoners/by-puuid/${puuid}`, 'tft-summoner');
  }

  async leagueByPuuid(platform, puuid) {
    return checked(await this.get(platform.host, `/tft/league/v1/by-puuid/${puuid}`, 'tft-league-entries'), isEntries, 'league entries') ?? [];
  }

  async activeGame(platform, puuid) {
    try {
      return await this.get(platform.host, `/lol/spectator/tft/v5/active-games/by-puuid/${puuid}`, 'tft-spectator');
    } catch (e) {
      if (e instanceof RiotError && e.code === 'not-found') return null;
      throw e;
    }
  }
}

export class FixtureTftSource {
  constructor(env, request) {
    this.env = env;
    this.origin = new URL(request.url).origin;
    this.kind = 'fixtures';
  }

  async read(path) {
    if (!this.env.ASSETS) return null;
    const res = await this.env.ASSETS.fetch(new Request(`${this.origin}/data/tft/fixtures/riot/${path}`));
    return res.ok ? res.json() : null;
  }

  async apexLeague(platform, tier, queue = 'ranked') {
    return checked(await this.read(`${platform.id}/league/${queue}/${tier}.json`), (v) => v === null || isLeagueList(v), `${tier} league`);
  }

  async matchIds(platform, puuid, start, count) {
    const ids = (await this.read(`${platform.id}/ids/${puuid}.json`)) ?? [];
    return ids.slice(start, start + count);
  }

  async match(platform, id) {
    return checked(await this.read(`${platform.id}/matches/${id}.json`), isTftMatch, `match ${id}`);
  }

  async account(platform, gameName, tagLine) {
    const key = (a, b) => `${String(a).toLowerCase().replace(/\s+/g, '')}#${String(b).toLowerCase()}`;
    const list = (await this.read(`${platform.id}/accounts.json`)) ?? [];
    const found = list.find((a) => key(a.gameName, a.tagLine) === key(gameName, tagLine));
    if (!found) throw new RiotError(404, 'not-found');
    return found;
  }

  async summoner(platform, puuid) {
    const s = await this.read(`${platform.id}/summoners/${puuid}.json`);
    if (!s) throw new RiotError(404, 'not-found');
    return s;
  }

  async leagueByPuuid(platform, puuid) {
    return (await this.read(`${platform.id}/by-puuid/${puuid}.json`)) ?? [];
  }

  async activeGame(platform, puuid) {
    return this.read(`${platform.id}/active/${puuid}.json`);
  }
}

/** TFT API allowed (TFT_RIOT_API_ENABLED=true). */
export const tftEnabled = (env) => String(env.TFT_RIOT_API_ENABLED ?? '').toLowerCase() === 'true';

/** Fixtures only outside production (the build refuses them in production too). */
export function tftSource(env, ctx, request) {
  const fixtures = String(env.TFT_DATA_SOURCE ?? '').toLowerCase() === 'fixtures' && String(env.DEPLOY_ENV ?? 'production') !== 'production';
  return fixtures ? new FixtureTftSource(env, request) : new RiotTftSource(env, ctx);
}
