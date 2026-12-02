// Every TFT read of the chain (collection → comps → statistics → published JSON) goes through TftDataSource:
//   - RiotTftSource: the Riot API (shared client of tools/lol-stats: limits, queue, Retry-After), only when
//     TFT_RIOT_API_ENABLED=true;
//   - FixtureTftSource: files of tools/tft-fixtures/ (recorded and pseudonymised games, or synthetic ones).
// Responses are validated with the zod schemas of riot-schema.ts: an invalid one is logged and ignored.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { RiotClient } from '../../../lol-stats/src/riot/client.ts';
import { regionOf, type Platform } from '../../../lol-stats/src/riot/routing.ts';
import type { TftQueue } from '../../../../src/app/tft/logic/tft-types.ts';
import { LEAGUE_QUEUES, type Tier } from '../config.ts';
import {
  accountSchema,
  activeGameSchema,
  leagueEntrySchema,
  leagueListSchema,
  matchSchema,
  summonerSchema,
  type AccountDto,
  type TftActiveGameDto,
  type TftLeagueEntryDto,
  type TftLeagueListDto,
  type TftMatchDto,
  type TftSummonerDto,
} from './riot-schema.ts';

const matchIdsSchema = z.array(z.string());

export type ApexTier = 'CHALLENGER' | 'GRANDMASTER' | 'MASTER';
export type DivisionTier = Exclude<Tier, ApexTier>;
export type Division = 'I' | 'II' | 'III' | 'IV';

export interface TftDataSource {
  readonly kind: 'riot' | 'fixtures';
  /** Requests sent (Riot) or files read (fixtures). */
  readonly stats: { requests: number; rateLimited: number; invalid: number };
  apexLeague(platform: Platform, tier: ApexTier, queue: TftQueue): Promise<TftLeagueListDto | null>;
  leagueEntries(platform: Platform, tier: DivisionTier, division: Division, page: number, queue: TftQueue): Promise<TftLeagueEntryDto[] | null>;
  /** Match ids of a player since `startTime` (Unix seconds), newest first. */
  matchIds(platform: Platform, puuid: string, startTime: number, count: number): Promise<string[] | null>;
  match(platform: Platform, matchId: string): Promise<TftMatchDto | null>;
  account(platform: Platform, gameName: string, tagLine: string): Promise<AccountDto | null>;
  summoner(platform: Platform, puuid: string): Promise<TftSummonerDto | null>;
  leagueByPuuid(platform: Platform, puuid: string): Promise<TftLeagueEntryDto[] | null>;
  activeGame(platform: Platform, puuid: string): Promise<TftActiveGameDto | null>;
}

/** Parses with a schema; logs and returns null when the response does not match (counted in `stats.invalid`). */
export function validate<S extends z.ZodTypeAny>(schema: S, value: unknown, what: string, stats: { invalid: number }): z.infer<S> | null {
  if (value === null || value === undefined) return null;
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  stats.invalid++;
  const issue = parsed.error.issues[0];
  console.warn(`ignored ${what}: invalid response (${issue?.path.join('.') ?? '?'}: ${issue?.message ?? 'unknown'})`);
  return null;
}

const ACCOUNT_REGION: Record<string, 'americas' | 'asia' | 'europe'> = { americas: 'americas', asia: 'asia', europe: 'europe', sea: 'asia' };

export class RiotTftSource implements TftDataSource {
  readonly kind = 'riot' as const;
  readonly stats = { requests: 0, rateLimited: 0, invalid: 0 };
  readonly client: RiotClient;

  constructor(client: RiotClient) {
    this.client = client;
  }

  private async get<S extends z.ZodTypeAny>(schema: S, what: string, routing: Parameters<RiotClient['get']>[0], method: string, path: string, query: Record<string, string | number> = {}) {
    const before = { r: this.client.stats.requests, l: this.client.stats.rateLimited };
    try {
      return validate(schema, await this.client.get<unknown>(routing, method, path, query), what, this.stats);
    } finally {
      this.stats.requests += this.client.stats.requests - before.r;
      this.stats.rateLimited += this.client.stats.rateLimited - before.l;
    }
  }

  apexLeague(platform: Platform, tier: ApexTier, queue: TftQueue) {
    const path = tier.toLowerCase();
    return this.get(leagueListSchema, `${tier} league`, platform, `tft-league-v1.${path}`, `/tft/league/v1/${path}`, { queue: LEAGUE_QUEUES[queue] });
  }

  async leagueEntries(platform: Platform, tier: DivisionTier, division: Division, page: number, queue: TftQueue) {
    const list = await this.get(leagueEntrySchema.array(), `${tier} ${division} entries`, platform, 'tft-league-v1.entries', `/tft/league/v1/entries/${tier}/${division}`, {
      queue: LEAGUE_QUEUES[queue],
      page,
    });
    return list;
  }

  matchIds(platform: Platform, puuid: string, startTime: number, count: number) {
    return this.get(matchIdsSchema, 'match ids', regionOf(platform), 'tft-match-v1.by-puuid', `/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids`, { startTime, count });
  }

  match(platform: Platform, matchId: string) {
    return this.get(matchSchema, `match ${matchId}`, regionOf(platform), 'tft-match-v1.matches', `/tft/match/v1/matches/${encodeURIComponent(matchId)}`);
  }

  account(platform: Platform, gameName: string, tagLine: string) {
    const region = ACCOUNT_REGION[regionOf(platform)] ?? 'europe';
    return this.get(accountSchema, 'account', region as Parameters<RiotClient['get']>[0], 'account-v1.by-riot-id', `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`);
  }

  summoner(platform: Platform, puuid: string) {
    return this.get(summonerSchema, 'summoner', platform, 'tft-summoner-v1.by-puuid', `/tft/summoner/v1/summoners/by-puuid/${encodeURIComponent(puuid)}`);
  }

  leagueByPuuid(platform: Platform, puuid: string) {
    return this.get(leagueEntrySchema.array(), 'league entries', platform, 'tft-league-v1.by-puuid', `/tft/league/v1/by-puuid/${encodeURIComponent(puuid)}`);
  }

  activeGame(platform: Platform, puuid: string) {
    return this.get(activeGameSchema, 'active game', platform, 'spectator-tft-v5.by-puuid', `/lol/spectator/tft/v5/active-games/by-puuid/${encodeURIComponent(puuid)}`);
  }
}

/** Root of the fixtures: tools/tft-fixtures (or TFT_FIXTURES_DIR). */
export const FIXTURES_DIR = process.env['TFT_FIXTURES_DIR'] || fileURLToPath(new URL('../../../tft-fixtures/', import.meta.url));

export interface FixtureMeta {
  /** Synthetic games generated from the static set data (no Riot data at all). */
  synthetic: boolean;
  /** Recorded with a development key, Riot IDs and PUUIDs pseudonymised. */
  recorded?: boolean;
  set: number;
  patch: string;
  previousPatch: string | null;
  generatedAt: string;
  platforms: string[];
  matches: number;
}

/**
 * Fixture files (`tools/tft-fixtures/`):
 *   meta.json
 *   {PLATFORM}/league/{queue}/{TIER}.json            LeagueListDTO
 *   {PLATFORM}/entries/{queue}/{TIER}-{DIV}-{page}.json  LeagueEntryDTO[]
 *   {PLATFORM}/ids/{puuid}.json                      match ids, newest first
 *   {PLATFORM}/matches/{matchId}.json                MatchDto
 *   {PLATFORM}/accounts.json                         AccountDto[]
 *   {PLATFORM}/summoners/{puuid}.json, by-puuid/{puuid}.json, active/{puuid}.json
 */
export class FixtureTftSource implements TftDataSource {
  readonly kind = 'fixtures' as const;
  readonly stats = { requests: 0, rateLimited: 0, invalid: 0 };
  readonly dir: string;

  constructor(dir = FIXTURES_DIR) {
    this.dir = dir;
  }

  meta(): FixtureMeta | null {
    const file = join(this.dir, 'meta.json');
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as FixtureMeta) : null;
  }

  private read(path: string): unknown {
    const file = join(this.dir, path);
    if (!existsSync(file)) return null;
    this.stats.requests++;
    return JSON.parse(readFileSync(file, 'utf8'));
  }

  async apexLeague(platform: Platform, tier: ApexTier, queue: TftQueue) {
    return validate(leagueListSchema, this.read(`${platform}/league/${queue}/${tier}.json`), `${tier} league`, this.stats);
  }

  async leagueEntries(platform: Platform, tier: DivisionTier, division: Division, page: number, queue: TftQueue) {
    return validate(leagueEntrySchema.array(), this.read(`${platform}/entries/${queue}/${tier}-${division}-${page}.json`), 'entries', this.stats);
  }

  async matchIds(platform: Platform, puuid: string, startTime: number, count: number) {
    const ids = validate(matchIdsSchema, this.read(`${platform}/ids/${puuid}.json`), 'match ids', this.stats);
    if (!ids) return null;
    // startTime: the ids of games played after it (the match files hold the date).
    return ids
      .filter((id) => {
        const m = this.read(`${platform}/matches/${id}.json`) as { info?: { game_datetime?: number } } | null;
        return !m?.info?.game_datetime || m.info.game_datetime >= startTime * 1000;
      })
      .slice(0, count);
  }

  async match(platform: Platform, matchId: string) {
    return validate(matchSchema, this.read(`${platform}/matches/${matchId}.json`), `match ${matchId}`, this.stats);
  }

  async account(platform: Platform, gameName: string, tagLine: string) {
    const list = (this.read(`${platform}/accounts.json`) as AccountDto[] | null) ?? [];
    const key = (a: string, b: string) => `${a.toLowerCase().replace(/\s+/g, '')}#${b.toLowerCase()}`;
    return validate(accountSchema, list.find((a) => a.gameName && a.tagLine && key(a.gameName, a.tagLine) === key(gameName, tagLine)) ?? null, 'account', this.stats);
  }

  async summoner(platform: Platform, puuid: string) {
    return validate(summonerSchema, this.read(`${platform}/summoners/${puuid}.json`), 'summoner', this.stats);
  }

  async leagueByPuuid(platform: Platform, puuid: string) {
    return validate(leagueEntrySchema.array(), this.read(`${platform}/by-puuid/${puuid}.json`) ?? [], 'league entries', this.stats);
  }

  async activeGame(platform: Platform, puuid: string) {
    return validate(activeGameSchema, this.read(`${platform}/active/${puuid}.json`), 'active game', this.stats);
  }
}
