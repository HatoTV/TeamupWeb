import { SAMPLED_TIERS, type SampledTier } from '../config.ts';
import { ROLES, type GameRecord, type PerfRecord, type Role } from '../extract/game.ts';

/**
 * Reference values of the player profiles (`public/data/lol/norms/{patch}.json`): for each tier × role, the
 * distribution of 7 end-of-game metrics over the collected ranked solo/duo games. The profile page turns a player's
 * values into percentiles against his own tier and role (radar and averages). Same formulas as
 * `src/app/LeagueOfLegends/profile/profile-metrics.ts` on the site.
 */
export const NORM_METRICS = ['csPerMin', 'dmgPerMin', 'visionPerMin', 'goldPerMin', 'kp', 'deathsPerMin', 'objPerMin'] as const;
export type NormMetric = (typeof NORM_METRICS)[number];

/** Histogram of each metric: upper bound (larger values go to the last bin) and bin width. */
const BINS: Record<NormMetric, { max: number; step: number }> = {
  csPerMin: { max: 14, step: 0.05 },
  dmgPerMin: { max: 3000, step: 10 },
  visionPerMin: { max: 6, step: 0.02 },
  goldPerMin: { max: 1000, step: 4 },
  kp: { max: 1, step: 0.005 },
  deathsPerMin: { max: 1, step: 0.0025 },
  objPerMin: { max: 4000, step: 10 },
};

/** Percentiles published for each metric: 0, 5, …, 100. */
export const NORM_QUANTILES = Array.from({ length: 21 }, (_, i) => i * 5);

/** Value of each metric for one participant of a game lasting `durationS` seconds. */
export function metricsOf(perf: PerfRecord, durationS: number): Record<NormMetric, number> {
  const min = Math.max(durationS / 60, 1);
  return {
    csPerMin: perf.cs / min,
    dmgPerMin: perf.dmg / min,
    visionPerMin: perf.vis / min,
    goldPerMin: perf.gold / min,
    kp: perf.tk > 0 ? Math.min(1, (perf.k + perf.a) / perf.tk) : 0,
    deathsPerMin: perf.d / min,
    objPerMin: perf.obj / min,
  };
}

export interface NormEntry {
  games: number;
  /** Per metric: mean and the values at NORM_QUANTILES. */
  metrics: Record<NormMetric, { mean: number; q: number[] }>;
}

export interface NormsJson {
  patch: string;
  generatedAt: string;
  quantiles: number[];
  /** Tier (CHALLENGER … IRON) → role (TOP … UTILITY) → entry; a tier × role under `minGames` games is absent. */
  tiers: Partial<Record<SampledTier, Partial<Record<Role, NormEntry>>>>;
}

class Histogram {
  readonly bins: Uint32Array;
  count = 0;
  sum = 0;

  private readonly spec: { max: number; step: number };

  constructor(spec: { max: number; step: number }) {
    this.spec = spec;
    this.bins = new Uint32Array(Math.ceil(spec.max / spec.step) + 1);
  }

  add(value: number): void {
    const v = Math.max(0, value);
    this.bins[Math.min(this.bins.length - 1, Math.floor(v / this.spec.step))]++;
    this.count++;
    this.sum += v;
  }

  /** Value at percentile `p` (0–100), the middle of the bin that holds it. */
  quantile(p: number): number {
    const target = (p / 100) * (this.count - 1);
    let seen = 0;
    for (let i = 0; i < this.bins.length; i++) {
      seen += this.bins[i]!;
      if (seen > target) return Math.min(this.spec.max, (i + 0.5) * this.spec.step);
    }
    return this.spec.max;
  }
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Counts the participants with performance data (records from 2026-12-02), by own tier (or the game's) and role. */
export class NormsCounter {
  private readonly groups = new Map<string, Record<NormMetric, Histogram>>();

  add(game: GameRecord): void {
    for (const p of game.participants) {
      if (!p.perf) continue;
      const key = `${p.tier ?? game.tier}|${p.role}`;
      let group = this.groups.get(key);
      if (!group) {
        group = Object.fromEntries(NORM_METRICS.map((m) => [m, new Histogram(BINS[m])])) as Record<NormMetric, Histogram>;
        this.groups.set(key, group);
      }
      const values = metricsOf(p.perf, game.durationS);
      for (const m of NORM_METRICS) group[m].add(values[m]);
    }
  }

  get size(): number {
    return this.groups.size;
  }

  file(patch: string, minGames: number, generatedAt = new Date().toISOString()): NormsJson {
    const tiers: NormsJson['tiers'] = {};
    for (const tier of SAMPLED_TIERS) {
      for (const role of ROLES) {
        const group = this.groups.get(`${tier}|${role}`);
        if (!group || group.csPerMin.count < minGames) continue;
        const metrics = Object.fromEntries(
          NORM_METRICS.map((m) => {
            const h = group[m];
            const digits = BINS[m].step < 0.01 ? 4 : BINS[m].step < 1 ? 2 : 0;
            return [m, { mean: round(h.sum / h.count, digits), q: NORM_QUANTILES.map((p) => round(h.quantile(p), digits)) }];
          })
        ) as NormEntry['metrics'];
        (tiers[tier] ??= {})[role] = { games: group.csPerMin.count, metrics };
      }
    }
    return { patch, generatedAt, quantiles: NORM_QUANTILES, tiers };
  }
}
