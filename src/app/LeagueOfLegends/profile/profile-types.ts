// Data of the LoL profile endpoints (worker/riot/lol.js, worker/riot/lol-compact.js).

export type LolQueueFilter = 'all' | 'solo' | 'flex' | 'aram';
export type RiotRole = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';
export const RIOT_ROLES: readonly RiotRole[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
export type Tier = 'IRON' | 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM' | 'EMERALD' | 'DIAMOND' | 'MASTER' | 'GRANDMASTER' | 'CHALLENGER';
export const APEX_TIERS: readonly string[] = ['MASTER', 'GRANDMASTER', 'CHALLENGER'];

export interface RankedEntry {
  tier: Tier | null;
  rank: string | null;
  lp: number;
  wins: number;
  losses: number;
}

export interface LolProfile {
  region: string;
  platform: string;
  account: { puuid: string; gameName: string; tagLine: string };
  summoner: { level: number; icon: number };
  ranked: { solo: RankedEntry | null; flex: RankedEntry | null };
  live: { start: number | null; queue: number | null } | null;
  updatedAt: number;
  refreshAvailableAt: number;
  // TODO(profile-history): LP history, LP per game and past seasons are out of scope (no snapshot storage yet).
}

export interface LolPlayer {
  puuid: string;
  name: string;
  tag: string;
  team: number;
  champ: number;
  level: number;
  role: string;
  spells: [number, number];
  runes: { primary: number; sub: number; perks: number[]; shards: number[] };
  k: number;
  d: number;
  a: number;
  cs: number;
  gold: number;
  dmg: number;
  taken: number;
  vision: number;
  wards: number;
  pinks: number;
  obj: number;
  items: number[];
  trinket: number;
  multi: number;
  firstBlood: boolean;
  win: boolean;
}

export interface LolTeam {
  id: number;
  win: boolean;
  kills: number;
  towers: number;
  dragons: number;
  barons: number;
}

export interface LolMatch {
  id: string;
  queue: number;
  start: number;
  /** Seconds. */
  duration: number;
  /** Game version "16.23" (season = major). */
  version: string;
  remake: boolean;
  teams: LolTeam[];
  players: LolPlayer[];
}

/** The owner's row of one cached match (season statistics). `w`: 1 win, 0 loss, 2 remake. */
export interface SeasonRow {
  id: string;
  q: number;
  t: number;
  dur: number;
  v: string;
  c: number;
  r: string;
  w: 0 | 1 | 2;
  k: number;
  d: number;
  a: number;
  cs: number;
  dmg: number;
  vis: number;
  gold: number;
  tk: number;
  obj: number;
}

export interface Mastery {
  champ: number;
  level: number;
  points: number;
  last: number;
}

export interface LiveGame {
  inGame: boolean;
  gameId?: number;
  queue?: number | null;
  mode?: string | null;
  start?: number | null;
  bans?: Array<{ champ: number; team: number }>;
  players?: Array<{
    puuid: string | null;
    riotId: string | null;
    team: number;
    champ: number;
    spells: [number, number];
    perks: { ids: number[]; primary: number; sub: number } | null;
    bot: boolean;
    rank: RankedEntry | null;
  }>;
}

/** Reference values by tier × role (public/data/lol/norms/{patch}.json, tools/lol-stats/src/aggregate/norms.ts). */
export type NormMetric = 'csPerMin' | 'dmgPerMin' | 'visionPerMin' | 'goldPerMin' | 'kp' | 'deathsPerMin' | 'objPerMin';
export interface NormEntry {
  games: number;
  metrics: Record<NormMetric, { mean: number; q: number[] }>;
}
export interface NormsFile {
  patch: string;
  generatedAt: string;
  quantiles: number[];
  tiers: Partial<Record<Tier, Partial<Record<RiotRole, NormEntry>>>>;
}

/** API error codes (worker/riot/client.js, worker/riot/http.js). */
export type ProfileErrorCode = 'not-found' | 'busy' | 'unavailable' | 'excluded' | 'bad-request' | 'too-soon' | 'rate-limited' | 'no-key' | 'forbidden';
