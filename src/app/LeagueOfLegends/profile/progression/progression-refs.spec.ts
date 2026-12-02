import { PUBLIC_FLAGS } from '../../../core/public-flags';
import {
  MapZones,
  RefStat,
  RoleRefs,
  deathsByZone,
  defaultReference,
  firstLast,
  mapPosition,
  nextTarget,
  priorities,
  prosVisible,
  resolveView,
  roleFromSlug,
  statPercentile,
  zoneOf,
} from './progression-refs';
import { STAT_KEYS, StatKey } from './role-stats.config';

const Q = Array.from({ length: 101 }, (_, i) => i);
/** Distribution uniform from 0 to `max`: value at percentile p = p × max / 100. */
const uniform = (max: number, tiers: RefStat['tiers'] = {}): RefStat => ({ q: Q.map((p) => (p * max) / 100), players: 1000, tiers, challenger: max * 0.8, challengerTop: max * 0.9 });

function refs(pros: RoleRefs['pros'] = null): RoleRefs {
  const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, uniform(10, { DIAMOND: 6, MASTER: 7, CHALLENGER: 8 })])) as Record<StatKey, RefStat>;
  return { patch: '16.23', patches: {}, generatedAt: '', quantiles: Q, challengerPlatforms: ['EUW1', 'KR'], roles: { MIDDLE: { players: 1000, stats } }, samples: {}, pros };
}

describe('Progression references', () => {
  it('interpolates the percentiles and inverts a « lower is better » stat', () => {
    const ref = uniform(10);
    expect(statPercentile('csPerMin', 7.25, ref, Q)).toBeCloseTo(72.5);
    expect(statPercentile('deaths', 2, ref, Q)).toBeCloseTo(80); // 2 deaths = 20th value → 80th percentile
    expect(statPercentile('deaths', 99, ref, Q)).toBe(0);
    expect(statPercentile('csPerMin', 5, undefined, Q)).toBeNull();
  });

  it('targets: next tier, Challenger for Master and Grandmaster, pros or the best Challenger quarter', () => {
    expect(nextTarget('GOLD', false)).toEqual({ kind: 'tier', tier: 'PLATINUM' });
    expect(nextTarget('DIAMOND', true)).toEqual({ kind: 'tier', tier: 'MASTER' });
    expect(nextTarget('MASTER', false)).toEqual({ kind: 'tier', tier: 'CHALLENGER' });
    expect(nextTarget('GRANDMASTER', true)).toEqual({ kind: 'tier', tier: 'CHALLENGER' });
    expect(nextTarget('CHALLENGER', true)).toEqual({ kind: 'pros' });
    expect(nextTarget('CHALLENGER', false)).toEqual({ kind: 'challenger-top' });
    expect(nextTarget(null, false)).toBeNull();
  });

  it('priorities: weight × positive percentile gap to the target, 3 best', () => {
    // Mid: csPerMin 3, gold15 2, dmgPerMin 3, dmgShare 2, kp 2, deaths 3. Master mean = 7 (70th percentile).
    const stats = {
      csPerMin: { mean: 5 }, // gap 20 × 3 = 60
      gold15: { mean: 6 }, // 10 × 2 = 20
      dmgPerMin: { mean: 6.5 }, // 5 × 3 = 15
      dmgShare: { mean: 8 }, // above: 0
      kp: { mean: 4 }, // 30 × 2 = 60 (tie with CS: the heavier weight first)
      deaths: { mean: 3 }, // 70th percentile vs Master 7 deaths = 30th: above
    };
    const list = priorities('MIDDLE', stats, refs(), { kind: 'tier', tier: 'MASTER' });
    expect(list.map((p) => p.stat)).toEqual(['csPerMin', 'kp', 'gold15']);
    expect(list[0]!.score).toBeCloseTo(60);
    expect(list[0]!.target).toBe(7);
    expect(list[0]!.guide).toBe('/lol/wavemanagement');
    // Nothing below the target: no priority (the page says « above the average on the 6 stats »).
    expect(priorities('MIDDLE', { csPerMin: { mean: 9 } }, refs(), { kind: 'tier', tier: 'MASTER' })).toEqual([]);
  });

  it('pros: hidden when the flag is false, Challenger is then the default reference', () => {
    const withPros = refs({ competition: 'LEC', period: '2026', roles: { MIDDLE: { csPerMin: 9 } } });
    expect(PUBLIC_FLAGS.proStats).toBeFalse(); // local and test builds: flag off
    expect(prosVisible(false, withPros)).toBeFalse();
    expect(prosVisible(true, refs())).toBeFalse(); // flag on but no pro data published
    expect(prosVisible(true, withPros)).toBeTrue();
    expect(defaultReference(false)).toBe('challenger');
    expect(defaultReference(true)).toBe('pros');
  });

  it('chart / bars toggle: URL parameter first, then the stored choice, radar by default', () => {
    expect(resolveView('barres', null)).toBe('barres');
    expect(resolveView('radar', 'barres')).toBe('radar');
    expect(resolveView(null, 'barres')).toBe('barres');
    expect(resolveView('nonsense', null)).toBe('radar');
    expect(resolveView(null, null)).toBe('radar');
  });

  it('role slugs of the URL', () => {
    expect(roleFromSlug('support')).toBe('UTILITY');
    expect(roleFromSlug('MID')).toBe('MIDDLE');
    expect(roleFromSlug('utility')).toBeNull();
    expect(roleFromSlug(null)).toBeNull();
  });

  it('trend header: mean of the first and last 10 games', () => {
    const values = Array.from({ length: 30 }, (_, i) => i);
    expect(firstLast(values)).toEqual({ first: 4.5, last: 24.5 });
    expect(firstLast([1, 3, 5])).toEqual({ first: 1, last: 5 }); // fewer than 20: halves
    expect(firstLast([1])).toBeNull();
  });
});

describe('Deaths map', () => {
  const zones: MapZones = {
    bounds: { min: { x: -120, y: -120 }, max: { x: 14870, y: 14980 } },
    zones: [
      { id: 'base', side: 'blue', polygon: [[-120, -120], [3000, -120], [3000, 3000], [-120, 3000]] },
      { id: 'river', polygon: [[6000, 6000], [9000, 6000], [9000, 9000], [6000, 9000]] },
    ],
  };

  it('converts game coordinates to the minimap, Y axis inverted', () => {
    expect(mapPosition(-120, -120, zones.bounds)).toEqual({ left: 0, top: 100 });
    expect(mapPosition(14870, 14980, zones.bounds)).toEqual({ left: 0 + 100, top: 0 });
    const mid = mapPosition(7375, 7430, zones.bounds);
    expect(mid.left).toBeCloseTo(50, 0);
    expect(mid.top).toBeCloseTo(50, 0);
    expect(mapPosition(99999, -9999, zones.bounds)).toEqual({ left: 100, top: 100 }); // clamped
  });

  it('zones from the player side, and deaths per zone', () => {
    expect(zoneOf(1000, 1000, true, zones)).toBe('base-ally');
    expect(zoneOf(1000, 1000, false, zones)).toBe('base-enemy');
    expect(zoneOf(7000, 7000, true, zones)).toBe('river');
    expect(zoneOf(12000, 2000, true, zones)).toBe('other');
    expect(
      deathsByZone(
        [
          [7000, 7000, 5, 1],
          [7100, 7100, 9, 0],
          [500, 500, 20, 1],
        ],
        zones
      )
    ).toEqual([
      { zone: 'river', count: 2 },
      { zone: 'base-ally', count: 1 },
    ]);
  });
});
