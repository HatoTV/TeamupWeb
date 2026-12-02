import { SAMPLED_TIERS, type SampledTier } from '../config.ts';
import { ROLES, type GameRecord, type Role } from '../extract/game.ts';
import {
  STATS,
  STAT_KEYS,
  type StatKey,
} from '../../../../src/app/LeagueOfLegends/profile/progression/role-stats.config.ts';

/**
 * References of the Progression tab (`public/data/lol/refs/{patch}.json`), from the stats of each sampled participant
 * (`rs`, same formulas as the site):
 *   - population = means per player in a role (at least `minPlayerGames` games in the role; a timeline stat also
 *     needs `minTimelineGames` games with a timeline), all tiers together;
 *   - percentiles: quantiles 0 to 100 of those player means, per role and stat (the page interpolates, and inverts
 *     a « lower is better » stat);
 *   - tier mean = mean of the player means of the tier;
 *   - `challenger` = mean of the Challenger AND Grandmaster players of `challengerPlatforms` (APEX_REF_TIERS);
 *     `challengerTop` = mean of the best quarter of them (target of a Grandmaster or Challenger player).
 * A player is only counted under his own tier (players of the collected lists; the others have no tier).
 */
/** Tiers of the « Challenger + GM » reference. */
export const APEX_REF_TIERS: readonly SampledTier[] = ['CHALLENGER', 'GRANDMASTER'];

export const REF_QUANTILES = Array.from({ length: 101 }, (_, i) => i);

export interface RefStat {
  /** Values at REF_QUANTILES (raw values, not inverted). */
  q: number[];
  players: number;
  tiers: Partial<Record<SampledTier, number>>;
  /** Challenger + Grandmaster players of `challengerPlatforms`. */
  challenger: number | null;
  challengerTop: number | null;
}

export interface RoleRefsJson {
  patch: string;
  /** Patches whose games were used (the previous one is added for a role with too few players). */
  patches: Partial<Record<Role, string[]>>;
  generatedAt: string;
  quantiles: number[];
  challengerPlatforms: string[];
  /** Tiers mixed in the `challenger` reference. */
  apexTiers: SampledTier[];
  roles: Partial<Record<Role, { players: number; stats: Partial<Record<StatKey, RefStat>> }>>;
  /** Sample sizes: players in the population and games, per role and tier (timeline: games with a timeline). */
  samples: Partial<Record<Role, Partial<Record<SampledTier, { players: number; games: number; timelineGames: number }>>>>;
}

export interface RoleRefsOptions {
  minPlayerGames: number;
  minTimelineGames: number;
  minTierPlayers: number;
  challengerPlatforms: readonly string[];
}

interface PlayerAcc {
  tier: number;
  platform: string;
  games: number;
  timelineGames: number;
  sums: Float64Array;
  counts: Uint16Array;
}

const STAT_INDEX = new Map(STAT_KEYS.map((k, i) => [k, i]));
const TIMELINE_STATS = new Set(STAT_KEYS.filter((k) => STATS[k].source === 'timeline'));

export class RoleRefsCounter {
  private readonly players = new Map<string, PlayerAcc>();
  /** Set while the previous patch is added for the roles with too few players. */
  onlyRoles: ReadonlySet<Role> | null = null;
  private readonly usedPatches = new Map<Role, Set<string>>();

  private readonly options: RoleRefsOptions;

  constructor(options: RoleRefsOptions) {
    this.options = options;
  }

  add(game: GameRecord): void {
    for (const p of game.participants) {
      if (!p.rs || !p.tier || !p.puuid || (this.onlyRoles && !this.onlyRoles.has(p.role))) continue;
      const key = `${p.puuid}|${p.role}`;
      let acc = this.players.get(key);
      if (!acc) {
        acc = { tier: SAMPLED_TIERS.indexOf(p.tier), platform: game.platform, games: 0, timelineGames: 0, sums: new Float64Array(STAT_KEYS.length), counts: new Uint16Array(STAT_KEYS.length) };
        this.players.set(key, acc);
      }
      acc.games++;
      let timeline = false;
      for (const [k, v] of Object.entries(p.rs) as Array<[StatKey, number]>) {
        const i = STAT_INDEX.get(k);
        if (i === undefined || !Number.isFinite(v)) continue;
        acc.sums[i] += v;
        acc.counts[i]++;
        if (TIMELINE_STATS.has(k)) timeline = true;
      }
      if (timeline) acc.timelineGames++;
      let used = this.usedPatches.get(p.role);
      if (!used) this.usedPatches.set(p.role, (used = new Set()));
      used.add(game.patch);
    }
  }

  /** Players in the population of each role (at least minPlayerGames games). */
  populations(): Record<Role, number> {
    const out = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
    for (const [key, acc] of this.players) if (acc.games >= this.options.minPlayerGames) out[key.split('|')[1] as Role]++;
    return out;
  }

  file(patch: string, generatedAt = new Date().toISOString()): RoleRefsJson {
    const { minPlayerGames, minTimelineGames, minTierPlayers, challengerPlatforms } = this.options;
    const byRole = new Map<Role, PlayerAcc[]>();
    for (const [key, acc] of this.players) {
      const role = key.split('|')[1] as Role;
      if (!byRole.has(role)) byRole.set(role, []);
      byRole.get(role)!.push(acc);
    }
    const roles: RoleRefsJson['roles'] = {};
    const samples: RoleRefsJson['samples'] = {};
    const patches: RoleRefsJson['patches'] = {};
    for (const role of ROLES) {
      const all = byRole.get(role) ?? [];
      const pop = all.filter((a) => a.games >= minPlayerGames);
      const tierSamples: Partial<Record<SampledTier, { players: number; games: number; timelineGames: number }>> = {};
      for (const a of pop) {
        const s = (tierSamples[SAMPLED_TIERS[a.tier]!] ??= { players: 0, games: 0, timelineGames: 0 });
        s.players++;
        s.games += a.games;
        s.timelineGames += a.timelineGames;
      }
      samples[role] = tierSamples;
      if (!pop.length) continue;
      patches[role] = [...(this.usedPatches.get(role) ?? [])].sort();
      const stats: Partial<Record<StatKey, RefStat>> = {};
      for (const key of STAT_KEYS) {
        const i = STAT_INDEX.get(key)!;
        const need = TIMELINE_STATS.has(key) ? minTimelineGames : minPlayerGames;
        const means = pop.filter((a) => a.counts[i]! >= need).map((a) => ({ a, v: a.sums[i]! / a.counts[i]! }));
        if (!means.length) continue;
        const sorted = means.map((m) => m.v).sort((x, y) => x - y);
        const tiers: Partial<Record<SampledTier, number>> = {};
        for (const tier of SAMPLED_TIERS) {
          const list = means.filter((m) => SAMPLED_TIERS[m.a.tier] === tier).map((m) => m.v);
          if (list.length >= minTierPlayers) tiers[tier] = round(mean(list));
        }
        const chall = means.filter((m) => APEX_REF_TIERS.includes(SAMPLED_TIERS[m.a.tier]!) && challengerPlatforms.includes(m.a.platform)).map((m) => m.v);
        const best = [...chall].sort((x, y) => (STATS[key].lowerIsBetter ? x - y : y - x)).slice(0, Math.max(1, Math.floor(chall.length / 4)));
        stats[key] = {
          q: REF_QUANTILES.map((p) => round(quantile(sorted, p))),
          players: means.length,
          tiers,
          challenger: chall.length >= minTierPlayers ? round(mean(chall)) : null,
          challengerTop: chall.length >= minTierPlayers ? round(mean(best)) : null,
        };
      }
      roles[role] = { players: pop.length, stats };
    }
    return { patch, patches, generatedAt, quantiles: REF_QUANTILES, challengerPlatforms: [...challengerPlatforms], apexTiers: [...APEX_REF_TIERS], roles, samples };
  }
}

const mean = (list: readonly number[]) => list.reduce((s, v) => s + v, 0) / list.length;
const round = (v: number) => Math.round(v * 10_000) / 10_000;

/** Value at percentile p (0–100) of sorted values, linear between ranks. */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return 0;
  const pos = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}
