// Calculations of the « Progression » tab (pure functions, no runtime import: loaded by the site, by the Worker
// (worker/riot/lol-progression.js, server-side computation) and by tools/lol-stats (reference values), so that the
// three use exactly the same formulas). Unit tested in progression-calc.spec.ts on two real recorded games.

import type { LolRole, StatKey } from './role-stats.config.ts';

const ROLES: readonly string[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const MS_15 = 15 * 60_000;

// ---------- Inputs ----------

/** Participant of a compact match (worker/riot/lol-compact.js, format `cv` 2). Optional fields: absent in v1. */
export interface CalcPlayer {
  puuid: string;
  /** participantId (1–10); the index + 1 when absent. */
  pid?: number;
  team: number;
  champ: number;
  /** Raw `teamPosition` (empty when Riot gave none). Absent in v1: `role` is used. */
  pos?: string;
  role: string;
  k: number;
  d: number;
  a: number;
  cs: number;
  gold: number;
  dmg: number;
  vision: number;
  /** damageDealtToBuildings, detectorWardsPlaced, wardsKilled (v2). */
  bld?: number;
  cw?: number;
  wk?: number;
  win: boolean;
}

export interface CalcMatch {
  id: string;
  queue: number;
  start: number;
  /** Seconds. */
  duration: number;
  remake: boolean;
  /** Compact format version (2: fields of the Progression tab). */
  cv?: number;
  teams: Array<{ id: number; win: boolean; kills: number; epic?: number }>;
  players: CalcPlayer[];
}

/** Values at a minute for one participant: [totalGold, minionsKilled + jungleMinionsKilled, xp]. */
export type FrameValues = [number, number, number];
/** CHAMPION_KILL: [timestamp ms, killerId, victimId, assisting ids, x, y]. */
export type KillEvent = [number, number, number, number[], number, number];

/** What the tab keeps of a match-v5 timeline (stored once per match, permanently). Index = participantId − 1. */
export interface TimelineExtract {
  tv: 1;
  id: string;
  frames: { '10'?: Array<FrameValues | null>; '15'?: Array<FrameValues | null> };
  kills: KillEvent[];
}

/** The parts of a match-v5 TimelineDto read by extractTimeline. */
export interface RawTimeline {
  metadata?: { matchId?: string };
  info?: {
    frames?: Array<{
      timestamp?: number;
      participantFrames?: Record<string, { participantId?: number; totalGold?: number; minionsKilled?: number; jungleMinionsKilled?: number; xp?: number }>;
      events?: Array<{ type?: string; timestamp?: number; killerId?: number; victimId?: number; assistingParticipantIds?: number[]; position?: { x?: number; y?: number } }>;
    }>;
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Timeline → extract: frames[10] and frames[15] (minute n = frames[n]) and the champion kills. */
export function extractTimeline(tl: RawTimeline, id: string): TimelineExtract | null {
  const frames = tl?.info?.frames;
  if (!Array.isArray(frames)) return null;
  const at = (n: number): Array<FrameValues | null> | undefined => {
    const pf = frames[n]?.participantFrames;
    if (!pf) return undefined;
    const out: Array<FrameValues | null> = Array.from({ length: 10 }, () => null);
    for (const [key, f] of Object.entries(pf)) {
      const pid = num(f?.participantId) ?? Number(key);
      const gold = num(f?.totalGold);
      const cs = num(f?.minionsKilled);
      const jungle = num(f?.jungleMinionsKilled);
      const xp = num(f?.xp);
      if (pid >= 1 && pid <= 10 && gold !== null && cs !== null && jungle !== null && xp !== null) out[pid - 1] = [gold, cs + jungle, xp];
    }
    return out;
  };
  const kills: KillEvent[] = [];
  for (const f of frames) {
    for (const e of f.events ?? []) {
      if (e.type !== 'CHAMPION_KILL') continue;
      const t = num(e.timestamp);
      const killer = num(e.killerId);
      const victim = num(e.victimId);
      if (t === null || killer === null || victim === null) continue;
      kills.push([t, killer, victim, (e.assistingParticipantIds ?? []).filter((x) => typeof x === 'number'), num(e.position?.x) ?? -1, num(e.position?.y) ?? -1]);
    }
  }
  kills.sort((a, b) => a[0] - b[0]);
  return { tv: 1, id, frames: { ...(at(10) ? { '10': at(10) } : {}), ...(at(15) ? { '15': at(15) } : {}) }, kills };
}

// ---------- One game ----------

const pidOf = (m: CalcMatch, p: CalcPlayer) => p.pid ?? m.players.indexOf(p) + 1;
/** Role of a participant: `teamPosition` only (v2); a v1 record falls back to its stored role. */
const positionOf = (p: CalcPlayer) => (p.pos !== undefined ? p.pos : p.role);

/** Why a game is left out: remake, player absent, `teamPosition` empty or invalid. Null when the game counts. */
export function exclusionOf(m: CalcMatch, puuid: string): 'remake' | 'absent' | 'position' | null {
  if (m.remake) return 'remake';
  const p = m.players.find((x) => x.puuid === puuid);
  if (!p) return 'absent';
  return ROLES.includes(positionOf(p)) ? null : 'position';
}

interface StatContext {
  m: CalcMatch;
  p: CalcPlayer;
  pid: number;
  tl: TimelineExtract | null;
  min: number;
  /** The game lasted 15 minutes (stats « at 15 min »). */
  long15: boolean;
}

const teamOf = (c: StatContext) => c.m.players.filter((x) => x.team === c.p.team);
const killsOf = (c: StatContext) => (c.tl ? c.tl.kills : null);
const frameOf = (c: StatContext, minute: '10' | '15') => c.tl?.frames[minute]?.[c.pid - 1] ?? null;
/** undefined = the game is ignored for this stat only (field missing, team without kill…). */
type Formula = (c: StatContext) => number | undefined;

/** One formula per stat (role-stats.config.ts documents each of them). */
export const STAT_FORMULAS: Record<StatKey, Formula> = {
  csPerMin: (c) => c.p.cs / c.min,
  gold15: (c) => (c.long15 ? frameOf(c, '15')?.[0] : undefined),
  dmgPerMin: (c) => c.p.dmg / c.min,
  dmgShare: (c) => {
    const total = teamOf(c).reduce((s, x) => s + x.dmg, 0);
    return total > 0 ? c.p.dmg / total : undefined;
  },
  kp: (c) => {
    const kills = teamOf(c).reduce((s, x) => s + x.k, 0);
    return kills > 0 ? Math.min(1, (c.p.k + c.p.a) / kills) : undefined;
  },
  deaths: (c) => c.p.d,
  buildingsPerMin: (c) => (c.p.bld === undefined ? undefined : c.p.bld / c.min),
  soloKills: (c) => killsOf(c)?.filter((e) => e[1] === c.pid && e[3].length === 0).length,
  ka15: (c) => (c.long15 ? killsOf(c)?.filter((e) => e[0] < MS_15 && (e[1] === c.pid || e[3].includes(c.pid))).length : undefined),
  epicShare: (c) => {
    const own = c.m.teams.find((t) => t.id === c.p.team)?.epic;
    const other = c.m.teams.find((t) => t.id !== c.p.team)?.epic;
    if (own === undefined || other === undefined || own + other === 0) return undefined;
    return own / (own + other);
  },
  visionPerMin: (c) => c.p.vision / c.min,
  cs10: (c) => frameOf(c, '10')?.[1],
  goldPerMin: (c) => c.p.gold / c.min,
  ctrlWards: (c) => c.p.cw,
  wardsKilled: (c) => c.p.wk,
  deaths15: (c) => (c.long15 ? killsOf(c)?.filter((e) => e[0] < MS_15 && e[2] === c.pid).length : undefined),
};

export interface GameStats {
  id: string;
  start: number;
  role: LolRole;
  champ: number;
  win: boolean;
  stats: Partial<Record<StatKey, number>>;
}

/** All the stats of the player in one game, or null when the game is left out (exclusionOf). */
export function gameStats(m: CalcMatch, tl: TimelineExtract | null, puuid: string): GameStats | null {
  if (exclusionOf(m, puuid)) return null;
  const p = m.players.find((x) => x.puuid === puuid)!;
  const c: StatContext = { m, p, pid: pidOf(m, p), tl, min: Math.max(m.duration / 60, 1), long15: m.duration >= 900 };
  const stats: Partial<Record<StatKey, number>> = {};
  for (const key of Object.keys(STAT_FORMULAS) as StatKey[]) {
    const v = STAT_FORMULAS[key](c);
    if (v !== undefined && Number.isFinite(v)) stats[key] = v;
  }
  return { id: m.id, start: m.start, role: positionOf(p) as LolRole, champ: p.champ, win: p.win, stats };
}

// ---------- Lane phase ----------

export interface LaneGame {
  /** Own champion and the lane opponent's. */
  champ: number;
  opponent: number;
  win: boolean;
  /** Own minus the opponent's [gold, cs, xp] at 10 and 15 min (null without the frame or under 15 min). */
  at10: FrameValues | null;
  at15: FrameValues | null;
}

/** Lane opponent = the same `teamPosition` in the other team (for a jungler, the enemy jungler). */
export function laneOpponent(m: CalcMatch, puuid: string): CalcPlayer | null {
  const p = m.players.find((x) => x.puuid === puuid);
  if (!p) return null;
  return m.players.find((x) => x.team !== p.team && positionOf(x) === positionOf(p) && ROLES.includes(positionOf(x))) ?? null;
}

export function laneGame(m: CalcMatch, tl: TimelineExtract | null, puuid: string): LaneGame | null {
  if (exclusionOf(m, puuid)) return null;
  const p = m.players.find((x) => x.puuid === puuid)!;
  const o = laneOpponent(m, puuid);
  if (!o) return null;
  const diff = (minute: '10' | '15'): FrameValues | null => {
    if (minute === '15' && m.duration < 900) return null;
    const a = tl?.frames[minute]?.[pidOf(m, p) - 1];
    const b = tl?.frames[minute]?.[pidOf(m, o) - 1];
    return a && b ? [a[0] - b[0], a[1] - b[1], a[2] - b[2]] : null;
  };
  return { champ: p.champ, opponent: o.champ, win: p.win, at10: diff('10'), at15: diff('15') };
}

// ---------- Deaths map ----------

/** Deaths of the player: [x, y, minute, 1 when on the blue side (team 100)]; events without position skipped. */
export function deathPoints(m: CalcMatch, tl: TimelineExtract | null, puuid: string): Array<[number, number, number, 0 | 1]> {
  const p = m.players.find((x) => x.puuid === puuid);
  if (!p || !tl || exclusionOf(m, puuid)) return [];
  const pid = pidOf(m, p);
  return tl.kills.filter((e) => e[2] === pid && e[4] >= 0 && e[5] >= 0).map((e) => [e[4], e[5], Math.floor(e[0] / 60_000), p.team === 100 ? 1 : 0]);
}

// ---------- Constance ----------

export interface Cell {
  games: number;
  wins: number;
}

export interface Constance {
  overall: Cell;
  /** 1st, 2nd, 3rd, 4th and more game of a session. */
  byPlace: [Cell, Cell, Cell, Cell];
  /** The game after 2 losses in a row (same session or not). */
  afterTwoLosses: Cell;
  /** Under 25 min, 25 to 35 min, over 35 min. */
  byDuration: [Cell, Cell, Cell];
}

/**
 * Sessions = games less than `gapMs` apart (end of a game → start of the next one). Remakes are left out.
 * Rows: start `t` (ms), duration `dur` (s), result `w` (1 win, 0 loss, 2 remake), any order.
 */
export function constance(rows: ReadonlyArray<{ t: number; dur: number; w: number }>, gapMs = 30 * 60_000): Constance {
  const games = rows.filter((r) => r.w !== 2).sort((a, b) => a.t - b.t);
  const cell = (): Cell => ({ games: 0, wins: 0 });
  const out: Constance = { overall: cell(), byPlace: [cell(), cell(), cell(), cell()], afterTwoLosses: cell(), byDuration: [cell(), cell(), cell()] };
  const add = (c: Cell, win: boolean) => {
    c.games++;
    if (win) c.wins++;
  };
  let place = 0;
  for (let i = 0; i < games.length; i++) {
    const g = games[i]!;
    const prev = games[i - 1];
    place = prev && g.t - (prev.t + prev.dur * 1000) < gapMs ? place + 1 : 1;
    const win = g.w === 1;
    add(out.overall, win);
    add(out.byPlace[Math.min(place, 4) - 1]!, win);
    if (i >= 2 && games[i - 1]!.w === 0 && games[i - 2]!.w === 0) add(out.afterTwoLosses, win);
    add(out.byDuration[g.dur < 25 * 60 ? 0 : g.dur <= 35 * 60 ? 1 : 2]!, win);
  }
  return out;
}

// ---------- Matchups ----------

export interface MatchupLine {
  champ: number;
  /** The player's most played champion against this opponent (link to the matchup page). */
  mine: number;
  games: number;
  wins: number;
  /** Mean gold lead at 15 min over the games with a timeline (null without one). */
  gold15: number | null;
  goldGames: number;
}

/** Lane opponents met at least `min` times, from the hardest (lowest win rate) to the easiest. */
export function matchups(lanes: ReadonlyArray<LaneGame>, min = 5): MatchupLine[] {
  const by = new Map<number, { games: number; wins: number; gold: number; goldGames: number; mine: Map<number, number> }>();
  for (const l of lanes) {
    const e = by.get(l.opponent) ?? { games: 0, wins: 0, gold: 0, goldGames: 0, mine: new Map<number, number>() };
    e.games++;
    e.mine.set(l.champ, (e.mine.get(l.champ) ?? 0) + 1);
    if (l.win) e.wins++;
    if (l.at15) {
      e.gold += l.at15[0];
      e.goldGames++;
    }
    by.set(l.opponent, e);
  }
  return [...by]
    .filter(([, e]) => e.games >= min)
    .map(([champ, e]) => ({
      champ,
      mine: [...e.mine].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0],
      games: e.games,
      wins: e.wins,
      gold15: e.goldGames ? e.gold / e.goldGames : null,
      goldGames: e.goldGames,
    }))
    .sort((a, b) => a.wins / a.games - b.wins / b.games || b.games - a.games || a.champ - b.champ);
}

// ---------- The tab's data ----------

export interface SourceGame {
  id: string;
  match: CalcMatch | null;
  timeline: TimelineExtract | null;
}

export interface ProgressionInput {
  puuid: string;
  /** Games of the period (queue filter), newest first; `match` null when not cached yet. */
  period: readonly SourceGame[];
  /** Cached games of the season (queue filter), newest first: lane opponents. */
  season: readonly SourceGame[];
  /** Season rows of the queue: constance. */
  rows: ReadonlyArray<{ t: number; dur: number; w: number }>;
  /** Requested role, or null for the most played one of the period. */
  role: LolRole | null;
  minMatchupGames: number;
  sessionGapMs: number;
}

export interface ProgressionData {
  role: LolRole | null;
  /** Games per role over the period (after the exclusions). */
  roles: Record<LolRole, number>;
  /** Games of the period that count (all roles) and of the chosen role. */
  periodGames: number;
  games: number;
  /** Mean of each stat over the role's games (null when no game has it) and its number of games. */
  stats: Partial<Record<StatKey, { mean: number; n: number }>>;
  /** Role games, oldest first: values of every stat (trend chart). */
  series: Array<{ id: string; t: number; champ: number; win: boolean; s: Partial<Record<StatKey, number>> }>;
  lane: {
    games: number;
    at10: { gold: number; cs: number; xp: number; n: number } | null;
    at15: { gold: number; cs: number; xp: number; n: number } | null;
    /** Share of the games ahead in gold at 15 min, and the win rates ahead / behind. */
    ahead15: Cell;
    winAhead: Cell;
    winBehind: Cell;
  };
  deaths: Array<[number, number, number, 0 | 1]>;
  matchups: MatchupLine[];
  constance: Constance;
  /** Ids still to fetch: matches (or older compact format) and the role games' timelines. */
  missing: { matches: string[]; timelines: string[] };
}

const emptyRoles = (): Record<LolRole, number> => ({ TOP: 0, JUNGLE: 0, MIDDLE: 0, BOTTOM: 0, UTILITY: 0 });

/** Builds the whole tab from the cached games (pure: the Worker reads the caches and calls it). */
export function buildProgression(input: ProgressionInput): ProgressionData {
  const { puuid } = input;
  const roles = emptyRoles();
  const counted: Array<{ g: SourceGame; s: GameStats }> = [];
  const missingMatches: string[] = [];
  for (const g of input.period) {
    if (!g.match || (g.match.cv ?? 1) < 2) {
      missingMatches.push(g.id);
      continue;
    }
    const s = gameStats(g.match, g.timeline, puuid);
    if (!s) continue;
    roles[s.role]++;
    counted.push({ g, s });
  }
  const role =
    input.role ??
    ((Object.entries(roles) as Array<[LolRole, number]>).sort((a, b) => b[1] - a[1]).find(([, n]) => n > 0)?.[0] ?? null);
  const mine = counted.filter((x) => x.s.role === role);

  const sums = new Map<StatKey, { sum: number; n: number }>();
  for (const { s } of mine) {
    for (const [k, v] of Object.entries(s.stats) as Array<[StatKey, number]>) {
      const e = sums.get(k) ?? { sum: 0, n: 0 };
      e.sum += v;
      e.n++;
      sums.set(k, e);
    }
  }
  const stats: ProgressionData['stats'] = {};
  for (const [k, e] of sums) stats[k] = { mean: e.sum / e.n, n: e.n };

  const lanes = mine.map((x) => laneGame(x.g.match!, x.g.timeline, puuid)).filter((l): l is LaneGame => !!l);
  const mean3 = (list: FrameValues[]) =>
    list.length ? { gold: list.reduce((s, v) => s + v[0], 0) / list.length, cs: list.reduce((s, v) => s + v[1], 0) / list.length, xp: list.reduce((s, v) => s + v[2], 0) / list.length, n: list.length } : null;
  const with15 = lanes.filter((l) => l.at15);
  const ahead = with15.filter((l) => l.at15![0] > 0);
  const behind = with15.filter((l) => l.at15![0] < 0);

  const seasonLanes = input.season
    .filter((g) => g.match && (g.match.cv ?? 1) >= 2)
    .map((g) => ({ g, s: gameStats(g.match!, g.timeline, puuid) }))
    .filter((x) => x.s?.role === role)
    .map((x) => laneGame(x.g.match!, x.g.timeline, puuid))
    .filter((l): l is LaneGame => !!l);

  return {
    role,
    roles,
    periodGames: counted.length,
    games: mine.length,
    stats,
    series: [...mine].reverse().map(({ s }) => ({ id: s.id, t: s.start, champ: s.champ, win: s.win, s: s.stats })),
    lane: {
      games: lanes.length,
      at10: mean3(lanes.map((l) => l.at10).filter((v): v is FrameValues => !!v)),
      at15: mean3(with15.map((l) => l.at15!)),
      ahead15: { games: with15.length, wins: ahead.length },
      winAhead: { games: ahead.length, wins: ahead.filter((l) => l.win).length },
      winBehind: { games: behind.length, wins: behind.filter((l) => l.win).length },
    },
    deaths: mine.flatMap((x) => deathPoints(x.g.match!, x.g.timeline, puuid)),
    matchups: matchups(seasonLanes, input.minMatchupGames),
    constance: constance(input.rows, input.sessionGapMs),
    missing: { matches: missingMatches, timelines: mine.filter((x) => !x.g.timeline).map((x) => x.g.id) },
  };
}
