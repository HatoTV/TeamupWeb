// Riot ID and platform rules shared by the site (search, profile routes) and the Cloudflare Worker (worker/riot/*,
// bundled by wrangler): one source for the validation done on both sides.

export interface RiotPlatform {
  /** URL segment, e.g. `euw`. */
  slug: string;
  /** Riot platform id, e.g. `EUW1`. */
  id: string;
  label: string;
  /** Host of the platform APIs (summoner, league, spectator…). */
  host: string;
  /** Regional routing of account-v1. */
  account: 'americas' | 'asia' | 'europe';
  /** Regional routing of match-v5 and tft-match-v1. */
  matches: 'americas' | 'asia' | 'europe' | 'sea';
  /** Tag given by default to the accounts of the region (search suggestions when the tag is not typed). */
  defaultTag: string;
}

/** Whitelist of the Riot platforms (list of the Riot developer portal). EUW first: default region. */
export const RIOT_PLATFORMS: readonly RiotPlatform[] = [
  { slug: 'euw', id: 'EUW1', label: 'EUW', host: 'euw1', account: 'europe', matches: 'europe', defaultTag: 'EUW' },
  { slug: 'eune', id: 'EUN1', label: 'EUNE', host: 'eun1', account: 'europe', matches: 'europe', defaultTag: 'EUNE' },
  { slug: 'tr', id: 'TR1', label: 'TR', host: 'tr1', account: 'europe', matches: 'europe', defaultTag: 'TR1' },
  { slug: 'ru', id: 'RU', label: 'RU', host: 'ru', account: 'europe', matches: 'europe', defaultTag: 'RU1' },
  { slug: 'me', id: 'ME1', label: 'ME', host: 'me1', account: 'europe', matches: 'europe', defaultTag: 'ME1' },
  { slug: 'na', id: 'NA1', label: 'NA', host: 'na1', account: 'americas', matches: 'americas', defaultTag: 'NA1' },
  { slug: 'br', id: 'BR1', label: 'BR', host: 'br1', account: 'americas', matches: 'americas', defaultTag: 'BR1' },
  { slug: 'lan', id: 'LA1', label: 'LAN', host: 'la1', account: 'americas', matches: 'americas', defaultTag: 'LAN' },
  { slug: 'las', id: 'LA2', label: 'LAS', host: 'la2', account: 'americas', matches: 'americas', defaultTag: 'LAS' },
  { slug: 'oce', id: 'OC1', label: 'OCE', host: 'oc1', account: 'americas', matches: 'sea', defaultTag: 'OCE' },
  { slug: 'kr', id: 'KR', label: 'KR', host: 'kr', account: 'asia', matches: 'asia', defaultTag: 'KR1' },
  { slug: 'jp', id: 'JP1', label: 'JP', host: 'jp1', account: 'asia', matches: 'asia', defaultTag: 'JP1' },
  { slug: 'sg', id: 'SG2', label: 'SEA', host: 'sg2', account: 'asia', matches: 'sea', defaultTag: 'SG2' },
  { slug: 'tw', id: 'TW2', label: 'TW', host: 'tw2', account: 'asia', matches: 'sea', defaultTag: 'TW2' },
  { slug: 'vn', id: 'VN2', label: 'VN', host: 'vn2', account: 'asia', matches: 'sea', defaultTag: 'VN2' },
];

export const DEFAULT_PLATFORM = 'euw';

export function platformBySlug(slug: string | null | undefined): RiotPlatform | null {
  const s = (slug ?? '').toLowerCase();
  return RIOT_PLATFORMS.find((p) => p.slug === s) ?? null;
}

export function platformById(id: string | null | undefined): RiotPlatform | null {
  const s = (id ?? '').toUpperCase();
  return RIOT_PLATFORMS.find((p) => p.id === s) ?? null;
}

export interface RiotId {
  gameName: string;
  tagLine: string;
}

/** Riot rules: game name 3 to 16 characters, tag line 3 to 5 letters or digits. */
export const GAME_NAME_MIN = 3;
export const GAME_NAME_MAX = 16;
export const TAG_MIN = 3;
export const TAG_MAX = 5;

// Letters and digits of any script, spaces and the few signs Riot allows in names; never `#`, `/`, `?`, `\` or controls.
const GAME_NAME_RE = /^[\p{L}\p{N}\p{M} ._'-]+$/u;
const TAG_RE = /^[\p{L}\p{N}]+$/u;

const length = (s: string) => [...s].length;

export function isValidRiotId(id: RiotId): boolean {
  const name = id.gameName;
  const tag = id.tagLine;
  return (
    name.trim() === name &&
    length(name) >= GAME_NAME_MIN &&
    length(name) <= GAME_NAME_MAX &&
    GAME_NAME_RE.test(name) &&
    length(tag) >= TAG_MIN &&
    length(tag) <= TAG_MAX &&
    TAG_RE.test(tag)
  );
}

/** "Pseudo#TAG" typed by a user (spaces around trimmed) → Riot ID, or null when it is not a valid one. */
export function parseRiotIdInput(input: string): RiotId | null {
  const i = input.lastIndexOf('#');
  if (i < 0) return null;
  const id = { gameName: input.slice(0, i).trim().replace(/\s+/g, ' '), tagLine: input.slice(i + 1).trim() };
  return isValidRiotId(id) ? id : null;
}

/** URL segment `Pseudo-TAG` (the tag never contains a dash: the last one separates them). */
export function riotIdSlug(id: RiotId): string {
  return `${id.gameName}-${id.tagLine}`;
}

export function parseRiotIdSlug(slug: string): RiotId | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    return null;
  }
  const i = decoded.lastIndexOf('-');
  if (i <= 0) return null;
  const id = { gameName: decoded.slice(0, i), tagLine: decoded.slice(i + 1) };
  return isValidRiotId(id) ? id : null;
}

/** Key used to compare two Riot IDs (Riot IDs are case-insensitive). */
export function riotIdKey(id: RiotId): string {
  return `${id.gameName.toLowerCase().replace(/\s+/g, '')}#${id.tagLine.toLowerCase()}`;
}

/** Riot PUUIDs are 78 characters of [A-Za-z0-9_-]. */
export function isValidPuuid(puuid: string | null | undefined): puuid is string {
  return typeof puuid === 'string' && /^[A-Za-z0-9_-]{70,90}$/.test(puuid);
}

/** Match ids: `EUW1_7212345678`. */
export function isValidMatchId(id: string | null | undefined): id is string {
  return typeof id === 'string' && /^[A-Z0-9]{2,5}_\d{5,15}$/.test(id);
}
