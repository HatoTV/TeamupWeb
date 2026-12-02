// Client side of the Progression tab: references (public/data/lol/refs/{patch}.json, tools/lol-stats/src/aggregate/
// role-refs.ts), percentiles, the « 3 priorities », the deaths map. Pure functions, unit tested.

import { percentileOf } from '../profile-metrics';
import { Tier } from '../profile-types';
import { LolRole, ROLE_STATS, STATS, StatKey, guideFor } from './role-stats.config';

export interface RefStat {
  q: number[];
  players: number;
  tiers: Partial<Record<Tier, number>>;
  challenger: number | null;
  challengerTop: number | null;
}

export interface RoleRefs {
  patch: string;
  patches: Partial<Record<LolRole, string[]>>;
  generatedAt: string;
  quantiles: number[];
  challengerPlatforms: string[];
  roles: Partial<Record<LolRole, { players: number; stats: Partial<Record<StatKey, RefStat>> }>>;
  samples: Partial<Record<LolRole, Partial<Record<Tier, { players: number; games: number; timelineGames: number }>>>>;
  pros: { competition: string; period: string; roles: Partial<Record<LolRole, Partial<Record<StatKey, number>>>> } | null;
}

/** Percentile (0–100) of a value among the players of the role (all tiers); inverted for a « lower is better » stat. */
export function statPercentile(stat: StatKey, value: number, ref: RefStat | undefined, quantiles: readonly number[]): number | null {
  if (!ref?.q.length) return null;
  const p = percentileOf(value, ref.q, quantiles);
  return STATS[stat].lowerIsBetter ? 100 - p : p;
}

const LADDER: readonly Tier[] = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];

/** Target of the « 3 priorities »: the next tier; Challenger for Master and Grandmaster; pros or the best Challenger quarter for Challenger. */
export type Target = { kind: 'tier'; tier: Tier } | { kind: 'pros' } | { kind: 'challenger-top' };

export function nextTarget(tier: Tier | null, prosActive: boolean): Target | null {
  if (!tier) return null;
  if (tier === 'CHALLENGER') return prosActive ? { kind: 'pros' } : { kind: 'challenger-top' };
  if (tier === 'MASTER' || tier === 'GRANDMASTER') return { kind: 'tier', tier: 'CHALLENGER' };
  return { kind: 'tier', tier: LADDER[LADDER.indexOf(tier) + 1]! };
}

/** Value of a reference for a stat (null when it is not published). Challenger = the Challenger reference platforms. */
export function referenceValue(refs: RoleRefs | null, role: LolRole, stat: StatKey, target: Target | { kind: 'challenger' }): number | null {
  if (target.kind === 'pros') return refs?.pros?.roles[role]?.[stat] ?? null;
  const ref = refs?.roles[role]?.stats[stat];
  if (!ref) return null;
  if (target.kind === 'challenger') return ref.challenger;
  if (target.kind === 'challenger-top') return ref.challengerTop;
  // The Challenger tier of the references is the Challenger reference (platforms of LOL_STATS_CHALLENGER_PLATFORMS).
  return target.tier === 'CHALLENGER' ? ref.challenger : (ref.tiers[target.tier] ?? null);
}

export interface Priority {
  stat: StatKey;
  weight: number;
  value: number;
  target: number;
  pct: number;
  targetPct: number;
  score: number;
  guide: string | null;
}

/**
 * The 3 priorities: score = weight × max(0, percentile of the target − percentile of the player), the 3 best
 * strictly positive scores. Nothing else (no invented advice): the figures and the TeamUpp guide of the stat.
 */
export function priorities(role: LolRole, stats: Partial<Record<StatKey, { mean: number }>>, refs: RoleRefs | null, target: Target | null): Priority[] {
  if (!refs || !target) return [];
  const out: Priority[] = [];
  for (const { stat, weight } of ROLE_STATS[role]) {
    const value = stats[stat]?.mean;
    const goal = referenceValue(refs, role, stat, target);
    const ref = refs.roles[role]?.stats[stat];
    if (value === undefined || goal === null) continue;
    const pct = statPercentile(stat, value, ref, refs.quantiles);
    const targetPct = statPercentile(stat, goal, ref, refs.quantiles);
    if (pct === null || targetPct === null) continue;
    const score = weight * Math.max(0, targetPct - pct);
    if (score > 0) out.push({ stat, weight, value, target: goal, pct, targetPct, score, guide: guideFor(stat, role) });
  }
  return out.sort((a, b) => b.score - a.score || b.weight - a.weight).slice(0, 3);
}

/** Better than (or equal to) a reference, in the stat's direction. */
export const isBetter = (stat: StatKey, value: number, ref: number) => (STATS[stat].lowerIsBetter ? value <= ref : value >= ref);

/** Mean of the first and of the last `n` values (trend header « 10 first → 10 last »), null under 2 values. */
export function firstLast(values: readonly number[], n = 10): { first: number; last: number } | null {
  if (values.length < 2) return null;
  const k = Math.min(n, Math.floor(values.length / 2));
  const mean = (list: readonly number[]) => list.reduce((s, v) => s + v, 0) / list.length;
  return { first: mean(values.slice(0, k)), last: mean(values.slice(-k)) };
}

// ---------- Deaths map ----------

export interface MapZones {
  /** Summoner's Rift bounds (Riot « Game Constants »: about −120/−120 to 14870/14980), Y up. */
  bounds: { min: { x: number; y: number }; max: { x: number; y: number } };
  /** Checked in order; `side` zones are the blue (team 100) or red base / jungle. */
  zones: Array<{ id: string; side?: 'blue' | 'red'; polygon: Array<[number, number]> }>;
}

/** Game coordinates → % of the minimap (left, top): Y axis inverted. */
export function mapPosition(x: number, y: number, bounds: MapZones['bounds']): { left: number; top: number } {
  const left = ((x - bounds.min.x) / (bounds.max.x - bounds.min.x)) * 100;
  const top = (1 - (y - bounds.min.y) / (bounds.max.y - bounds.min.y)) * 100;
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  return { left: clamp(left), top: clamp(top) };
}

function inPolygon(x: number, y: number, poly: ReadonlyArray<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Zone of a death, from the player's point of view: lanes, river, own / enemy jungle, own / enemy base, or `other`.
 * `blue`: the player was on the blue side (team 100).
 */
export function zoneOf(x: number, y: number, blue: boolean, zones: MapZones): string {
  const z = zones.zones.find((zone) => inPolygon(x, y, zone.polygon));
  if (!z) return 'other';
  if (!z.side) return z.id;
  return `${z.id}-${(z.side === 'blue') === blue ? 'ally' : 'enemy'}`;
}

/** Deaths per zone, the most frequent first. */
export function deathsByZone(points: ReadonlyArray<[number, number, number, 0 | 1]>, zones: MapZones): Array<{ zone: string; count: number }> {
  const counts = new Map<string, number>();
  for (const [x, y, , blue] of points) {
    const zone = zoneOf(x, y, blue === 1, zones);
    counts.set(zone, (counts.get(zone) ?? 0) + 1);
  }
  return [...counts].map(([zone, count]) => ({ zone, count })).sort((a, b) => b.count - a.count || a.zone.localeCompare(b.zone));
}

// ---------- URL ----------

/** Role in the URL (`?role=mid`): the site's role names. */
export const ROLE_SLUGS: Record<LolRole, string> = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'adc', UTILITY: 'support' };

export function roleFromSlug(slug: string | null): LolRole | null {
  const s = slug?.toLowerCase();
  return (Object.entries(ROLE_SLUGS) as Array<[LolRole, string]>).find(([, v]) => v === s)?.[0] ?? null;
}

// ---------- View of the role card ----------

export type ProfileView = 'radar' | 'barres';
export const VIEW_STORAGE_KEY = 'teamupp.progression.view';

/** View from the URL (`vue=radar|barres`), else the stored choice, else the radar. */
export function resolveView(param: string | null, stored: string | null): ProfileView {
  if (param === 'radar' || param === 'barres') return param;
  return stored === 'barres' ? 'barres' : 'radar';
}

/** Pros are shown (chip, table column, bars marker) only with the PRO_STATS_ENABLED flag AND published pro references. */
export const prosVisible = (flag: boolean, refs: RoleRefs | null): boolean => flag && !!refs?.pros;

/** Default reference of the radar: pros when they are active, else Challenger. */
export const defaultReference = (prosActive: boolean): 'pros' | 'challenger' => (prosActive ? 'pros' : 'challenger');
