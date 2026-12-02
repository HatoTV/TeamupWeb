// Calculations of the LoL profile (pure functions, unit tested in profile-metrics.spec.ts).
// Reference values: public/data/lol/norms/{patch}.json, same metric formulas as tools/lol-stats/src/aggregate/norms.ts.

import {
  LolMatch,
  LolPlayer,
  NormEntry,
  NormMetric,
  NormsFile,
  RIOT_ROLES,
  RiotRole,
  SeasonRow,
  Tier,
} from './profile-types';

export const ARAM_QUEUE = 450;

/** The profile owner in a match. */
export function ownerOf(match: LolMatch, puuid: string): LolPlayer | null {
  return match.players.find((p) => p.puuid === puuid) ?? null;
}

export const kdaRatio = (k: number, d: number, a: number) => (k + a) / Math.max(1, d);

/** Kills + assists over the team's kills (0 to 1). */
export function killParticipation(match: LolMatch, p: LolPlayer): number {
  const teamKills = match.players.filter((x) => x.team === p.team).reduce((s, x) => s + x.k, 0);
  return teamKills > 0 ? Math.min(1, (p.k + p.a) / teamKills) : 0;
}

/** The 7 metrics of the reference values for one game. */
export function gameMetrics(row: Pick<SeasonRow, 'cs' | 'dmg' | 'vis' | 'gold' | 'k' | 'd' | 'a' | 'tk' | 'obj' | 'dur'>): Record<NormMetric, number> {
  const min = Math.max(row.dur / 60, 1);
  return {
    csPerMin: row.cs / min,
    dmgPerMin: row.dmg / min,
    visionPerMin: row.vis / min,
    goldPerMin: row.gold / min,
    kp: row.tk > 0 ? Math.min(1, (row.k + row.a) / row.tk) : 0,
    deathsPerMin: row.d / min,
    objPerMin: row.obj / min,
  };
}

/** Owner's row of a match (same shape as the season rows stored by the Worker). */
export function rowOf(match: LolMatch, puuid: string): SeasonRow | null {
  const p = ownerOf(match, puuid);
  if (!p) return null;
  const tk = match.players.filter((x) => x.team === p.team).reduce((s, x) => s + x.k, 0);
  return {
    id: match.id,
    q: match.queue,
    t: match.start,
    dur: match.duration,
    v: match.version,
    c: p.champ,
    r: p.role,
    w: match.remake ? 2 : p.win ? 1 : 0,
    k: p.k,
    d: p.d,
    a: p.a,
    cs: p.cs,
    dmg: p.dmg,
    vis: p.vision,
    gold: p.gold,
    tk,
    obj: p.obj,
  };
}

// ---------- Summary ----------

export interface ChampionLine {
  champ: number;
  games: number;
  wins: number;
  k: number;
  d: number;
  a: number;
  kda: number;
  winRate: number;
  csPerMin: number;
}

export interface Summary {
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  k: number;
  d: number;
  a: number;
  kda: number;
  kp: number;
  /** Mean duration in seconds. */
  duration: number;
  champions: ChampionLine[];
  roles: Array<{ role: RiotRole; games: number; share: number }>;
}

/** Summary of rows (remakes excluded); champions by games played, then win rate. */
export function summarize(rows: readonly SeasonRow[]): Summary {
  const played = rows.filter((r) => r.w !== 2);
  const games = played.length;
  const wins = played.filter((r) => r.w === 1).length;
  const sum = (f: (r: SeasonRow) => number) => played.reduce((s, r) => s + f(r), 0);
  const byChamp = new Map<number, SeasonRow[]>();
  for (const r of played) byChamp.set(r.c, [...(byChamp.get(r.c) ?? []), r]);
  const champions = [...byChamp].map(([champ, list]): ChampionLine => {
    const k = list.reduce((s, r) => s + r.k, 0) / list.length;
    const d = list.reduce((s, r) => s + r.d, 0) / list.length;
    const a = list.reduce((s, r) => s + r.a, 0) / list.length;
    const w = list.filter((r) => r.w === 1).length;
    const minutes = list.reduce((s, r) => s + Math.max(r.dur / 60, 1), 0);
    return { champ, games: list.length, wins: w, k, d, a, kda: kdaRatio(k, d, a), winRate: w / list.length, csPerMin: list.reduce((s, r) => s + r.cs, 0) / minutes };
  });
  champions.sort((x, y) => y.games - x.games || y.winRate - x.winRate || x.champ - y.champ);
  const sr = played.filter((r) => (RIOT_ROLES as readonly string[]).includes(r.r));
  const roles = RIOT_ROLES.map((role) => {
    const n = sr.filter((r) => r.r === role).length;
    return { role, games: n, share: sr.length ? n / sr.length : 0 };
  });
  const k = games ? sum((r) => r.k) / games : 0;
  const d = games ? sum((r) => r.d) / games : 0;
  const a = games ? sum((r) => r.a) / games : 0;
  return {
    games,
    wins,
    losses: games - wins,
    winRate: games ? wins / games : 0,
    k,
    d,
    a,
    kda: kdaRatio(k, d, a),
    kp: games ? sum((r) => (r.tk > 0 ? Math.min(1, (r.k + r.a) / r.tk) : 0)) / games : 0,
    duration: games ? sum((r) => r.dur) / games : 0,
    champions,
    roles,
  };
}

/** Recent summary minus the season one: win rate and KP in points (0–1), KDA ratio, duration in seconds. */
export function seasonDeltas(recent: Summary, season: Summary): { winRate: number; kda: number; kp: number; duration: number } | null {
  if (!season.games || !recent.games) return null;
  return {
    winRate: recent.winRate - season.winRate,
    kda: recent.kda - season.kda,
    kp: recent.kp - season.kp,
    duration: recent.duration - season.duration,
  };
}

// ---------- Percentiles and radar ----------

/** Percentile (0–100) of `value` in a distribution given at `quantiles` (0, 5, …, 100), linear between them. */
export function percentileOf(value: number, q: readonly number[], quantiles: readonly number[]): number {
  if (!q.length) return 50;
  if (value <= q[0]!) return quantiles[0]!;
  if (value >= q[q.length - 1]!) return quantiles[quantiles.length - 1]!;
  for (let i = 1; i < q.length; i++) {
    if (value <= q[i]!) {
      const lo = q[i - 1]!;
      const hi = q[i]!;
      const t = hi > lo ? (value - lo) / (hi - lo) : 0.5;
      return quantiles[i - 1]! + t * (quantiles[i]! - quantiles[i - 1]!);
    }
  }
  return 100;
}

export const RADAR_AXES = ['combat', 'farm', 'vision', 'objectives', 'survival', 'consistency'] as const;
export type RadarAxis = (typeof RADAR_AXES)[number];

/**
 * Scores of one game (0–100, percentile against the reference values of the tier and of the game's role):
 *   combat = mean(pct damage/min, pct kill participation) · farm = pct CS/min · vision = pct vision/min
 *   objectives = pct objective damage/min · survival = 100 − pct deaths/min
 */
export function gameScores(row: SeasonRow, norm: NormEntry, quantiles: readonly number[]): Record<Exclude<RadarAxis, 'consistency'>, number> {
  const m = gameMetrics(row);
  const pct = (metric: NormMetric) => percentileOf(m[metric], norm.metrics[metric].q, quantiles);
  return {
    combat: (pct('dmgPerMin') + pct('kp')) / 2,
    farm: pct('csPerMin'),
    vision: pct('visionPerMin'),
    objectives: pct('objPerMin'),
    survival: 100 - pct('deathsPerMin'),
  };
}

export interface Radar {
  tier: Tier;
  games: number;
  scores: Record<RadarAxis, number>;
}

/** Reference values of a tier and role (null when not published yet). */
export function normFor(norms: NormsFile | null, tier: Tier | null, role: string): NormEntry | null {
  if (!norms || !tier) return null;
  return norms.tiers[tier]?.[role as RiotRole] ?? null;
}

/**
 * Radar over Summoner's Rift games with a role: mean of each game's scores. Consistency = share of the games whose
 * mean score (5 axes) reaches 50, the median of the tier (×100). Null without reference values or games.
 */
export function radar(rows: readonly SeasonRow[], norms: NormsFile | null, tier: Tier | null): Radar | null {
  if (!norms || !tier) return null;
  const scored = rows
    .filter((r) => r.w !== 2 && r.q !== ARAM_QUEUE)
    .map((r) => ({ r, norm: normFor(norms, tier, r.r) }))
    .filter((x): x is { r: SeasonRow; norm: NormEntry } => !!x.norm)
    .map((x) => gameScores(x.r, x.norm, norms.quantiles));
  if (!scored.length) return null;
  const mean = (axis: keyof (typeof scored)[number]) => scored.reduce((s, g) => s + g[axis], 0) / scored.length;
  const consistency = (100 * scored.filter((g) => (g.combat + g.farm + g.vision + g.objectives + g.survival) / 5 >= 50).length) / scored.length;
  return {
    tier,
    games: scored.length,
    scores: { combat: mean('combat'), farm: mean('farm'), vision: mean('vision'), objectives: mean('objectives'), survival: mean('survival'), consistency },
  };
}

/** Highest and lowest axes of the radar (« Strength » / « To work on »). */
export function strengthAndWeakness(r: Radar): { strength: RadarAxis; weakness: RadarAxis } {
  const sorted = [...RADAR_AXES].sort((a, b) => r.scores[b] - r.scores[a]);
  return { strength: sorted[0]!, weakness: sorted[sorted.length - 1]! };
}

/** Real value shown with an axis: the metric it is built on (mean of the games). */
export const AXIS_METRIC: Record<RadarAxis, NormMetric | null> = {
  combat: 'dmgPerMin',
  farm: 'csPerMin',
  vision: 'visionPerMin',
  objectives: 'objPerMin',
  survival: 'deathsPerMin',
  consistency: null,
};

export function meanMetric(rows: readonly SeasonRow[], metric: NormMetric): number {
  const list = rows.filter((r) => r.w !== 2);
  return list.length ? list.reduce((s, r) => s + gameMetrics(r)[metric], 0) / list.length : 0;
}

/** Mean of a metric for a tier, weighted by the roles the player played (null without reference values). */
export function tierMean(rows: readonly SeasonRow[], norms: NormsFile | null, tier: Tier | null, metric: NormMetric): number | null {
  const values = rows
    .filter((r) => r.w !== 2 && r.q !== ARAM_QUEUE)
    .map((r) => normFor(norms, tier, r.r)?.metrics[metric].mean)
    .filter((v): v is number => v !== undefined);
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
}

// ---------- Tags ----------

export type PlayerTag =
  | { kind: 'main-role'; role: RiotRole }
  | { kind: 'win-streak'; count: number }
  | { kind: 'loss-streak'; count: number }
  | { kind: 'expert'; champ: number }
  | { kind: 'vision' };

export const TAG_RULES = {
  mainRoleShare: 0.6,
  minStreak: 2,
  expertShare: 0.3,
  expertWinRate: 0.55,
  expertMinGames: 20,
  visionPercentile: 70,
} as const;

/** Current streak (newest first), remakes skipped: { win, count }. */
export function currentStreak(rowsNewestFirst: readonly SeasonRow[]): { win: boolean; count: number } | null {
  const played = rowsNewestFirst.filter((r) => r.w !== 2);
  if (!played.length) return null;
  const win = played[0]!.w === 1;
  let count = 0;
  for (const r of played) {
    if ((r.w === 1) !== win) break;
    count++;
  }
  return { win, count };
}

/**
 * Tags of the player:
 *   - « Main {role} »: at least 60 % of the recent Summoner's Rift games in that role;
 *   - win or loss streak of 2 or more (recent games, newest first);
 *   - « Expert {champion} »: at least 30 % of the season games, over 55 % wins, at least 20 games;
 *   - vision: mean vision percentile above 70 (radar).
 */
export function playerTags(recentNewestFirst: readonly SeasonRow[], season: readonly SeasonRow[], visionScore: number | null): PlayerTag[] {
  const tags: PlayerTag[] = [];
  const recent = summarize(recentNewestFirst);
  const main = recent.roles.find((r) => r.share >= TAG_RULES.mainRoleShare && r.games > 0);
  if (main) tags.push({ kind: 'main-role', role: main.role });
  const streak = currentStreak(recentNewestFirst);
  if (streak && streak.count >= TAG_RULES.minStreak) tags.push({ kind: streak.win ? 'win-streak' : 'loss-streak', count: streak.count });
  const s = summarize(season);
  const expert = s.champions.find(
    (c) => c.games >= TAG_RULES.expertMinGames && c.games / Math.max(1, s.games) >= TAG_RULES.expertShare && c.winRate > TAG_RULES.expertWinRate
  );
  if (expert) tags.push({ kind: 'expert', champ: expert.champ });
  if (visionScore !== null && visionScore > TAG_RULES.visionPercentile) tags.push({ kind: 'vision' });
  return tags;
}

// ---------- Played with ----------

export interface Mate {
  puuid: string;
  name: string;
  tag: string;
  games: number;
  wins: number;
}

/** Teammates met at least `min` times in the matches (same team as the owner), most frequent first. */
export function playedWith(matches: readonly LolMatch[], puuid: string, min = 2): Mate[] {
  const mates = new Map<string, Mate>();
  for (const m of matches) {
    const me = ownerOf(m, puuid);
    if (!me || m.remake) continue;
    for (const p of m.players) {
      if (p.team !== me.team || p.puuid === puuid || !p.puuid || !p.name) continue;
      const mate = mates.get(p.puuid) ?? { puuid: p.puuid, name: p.name, tag: p.tag, games: 0, wins: 0 };
      mate.games++;
      if (me.win) mate.wins++;
      mates.set(p.puuid, mate);
    }
  }
  return [...mates.values()].filter((m) => m.games >= min).sort((a, b) => b.games - a.games || b.wins - a.wins || a.name.localeCompare(b.name));
}

// ---------- Match badges ----------

/**
 * Performance score of a player in a match (MVP): 3 × min(KDA ratio, 10) / 10 + 3 × kill participation
 * + 2 × share of the team's champion damage + 1 × share of the team's vision score + 1 if the team won.
 */
export function performanceScore(match: LolMatch, p: LolPlayer): number {
  const team = match.players.filter((x) => x.team === p.team);
  const dmg = team.reduce((s, x) => s + x.dmg, 0);
  const vision = team.reduce((s, x) => s + x.vision, 0);
  return (
    (3 * Math.min(kdaRatio(p.k, p.d, p.a), 10)) / 10 +
    3 * killParticipation(match, p) +
    2 * (dmg ? p.dmg / dmg : 0) +
    (vision ? p.vision / vision : 0) +
    (p.win ? 1 : 0)
  );
}

/** The MVP: highest performance score of the 10 players (none for a remake). */
export function mvpOf(match: LolMatch): string | null {
  if (match.remake || !match.players.length) return null;
  return match.players.reduce((best, p) => (performanceScore(match, p) > performanceScore(match, best) ? p : best)).puuid;
}

export type MatchBadge = 'mvp' | 'double' | 'triple' | 'quadra' | 'penta' | 'first-blood';

export function badgesOf(match: LolMatch, p: LolPlayer): MatchBadge[] {
  const out: MatchBadge[] = [];
  if (mvpOf(match) === p.puuid) out.push('mvp');
  const multi = (['double', 'triple', 'quadra', 'penta'] as const)[p.multi - 2];
  if (multi) out.push(multi);
  if (p.firstBlood) out.push('first-blood');
  return out;
}

// ---------- Timeline (build order, skills, gold curve) ----------

export interface TimelineLike {
  metadata?: { participants?: string[] };
  info: {
    participants?: Array<{ participantId: number; puuid: string }>;
    frames: Array<{
      timestamp: number;
      participantFrames?: Record<string, { participantId: number; totalGold: number }>;
      events: Array<{ type: string; timestamp: number; participantId?: number; itemId?: number; beforeId?: number; skillSlot?: number; levelUpType?: string }>;
    }>;
  };
}

export function participantIdOf(timeline: TimelineLike, puuid: string): number | null {
  const fromInfo = timeline.info.participants?.find((p) => p.puuid === puuid)?.participantId;
  if (fromInfo) return fromInfo;
  const i = timeline.metadata?.participants?.indexOf(puuid) ?? -1;
  return i >= 0 ? i + 1 : null;
}

/** Purchases of a participant grouped by minute (undos removed), trinkets and wards kept. */
export function buildOrder(timeline: TimelineLike, participantId: number): Array<{ minute: number; items: number[] }> {
  const bought: Array<{ t: number; item: number }> = [];
  for (const f of timeline.info.frames) {
    for (const e of f.events) {
      if (e.participantId !== participantId) continue;
      if (e.type === 'ITEM_PURCHASED' && e.itemId) bought.push({ t: e.timestamp, item: e.itemId });
      if (e.type === 'ITEM_UNDO' && e.beforeId) {
        for (let i = bought.length - 1; i >= 0; i--) {
          if (bought[i]!.item === e.beforeId) {
            bought.splice(i, 1);
            break;
          }
        }
      }
    }
  }
  const groups: Array<{ minute: number; items: number[] }> = [];
  for (const b of bought.sort((x, y) => x.t - y.t)) {
    const minute = Math.floor(b.t / 60000);
    const last = groups[groups.length - 1];
    if (last && minute - last.minute <= 0) last.items.push(b.item);
    else groups.push({ minute, items: [b.item] });
  }
  return groups;
}

/** Skill slots (1 = Q … 4 = R) in level-up order. */
export function skillOrder(timeline: TimelineLike, participantId: number): number[] {
  return timeline.info.frames
    .flatMap((f) => f.events)
    .filter((e) => e.type === 'SKILL_LEVEL_UP' && e.participantId === participantId && e.levelUpType !== 'EVOLVE' && e.skillSlot)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((e) => e.skillSlot!);
}

/** Gold of team 100 minus team 200, minute by minute (participants 1–5 are team 100). */
export function goldCurve(timeline: TimelineLike): number[] {
  return timeline.info.frames
    .filter((f) => f.participantFrames)
    .map((f) =>
      Object.values(f.participantFrames!).reduce((s, pf) => s + (pf.participantId <= 5 ? pf.totalGold : -pf.totalGold), 0)
    );
}
