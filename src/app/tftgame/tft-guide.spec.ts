import { TFT_GUIDE, championsSeen } from './tft-guide.data';
import { healthZone, lossesLeft } from './tft-guide.logic';

describe('TFT guide figures', () => {
  it('shop odds add up to 100 at every level', () => {
    for (const l of TFT_GUIDE.levels) expect(l.odds.reduce((a, b) => a + b, 0)).withContext(`level ${l.level}`).toBe(100);
  });

  it('pool: 94 champions, 32 of them locked', () => {
    expect(TFT_GUIDE.pool.reduce((n, p) => n + p.champions, 0)).toBe(94);
    expect(TFT_GUIDE.pool.reduce((n, p) => n + p.locked, 0)).toBe(32);
  });

  it('4-cost champions seen with 30 gold', () => {
    expect([6, 7, 8].map((level) => championsSeen(4, level, 30))).toEqual([3.75, 7.5, 22.5]);
  });
});

describe('Health budget', () => {
  it('counts the losses left from the start of a stage', () => {
    const cases: Array<[number, number, number]> = [
      [80, 2, 10],
      [80, 4, 6],
      [35, 4, 3],
      [22, 4, 1],
      [40, 5, 2],
      [9, 5, 0],
    ];
    for (const [health, stage, losses] of cases) expect(lossesLeft(health, stage)).withContext(`${health} HP, stage ${stage}`).toBe(losses);
  });

  it('stage 6 and later keep the same loss', () => {
    expect(lossesLeft(100, 6)).toBe(6);
  });

  it('zones', () => {
    expect([10, 4, 3, 2, 1, 0].map(healthZone)).toEqual(['invest', 'invest', 'stabilise', 'stabilise', 'spend', 'spend']);
  });

  it('follows the Set 19 schedule: augments at 2-1, 3-2 and 4-2, a carousel at X-4 and monsters at X-7', () => {
    const at = (kind: string) => TFT_GUIDE.rounds.flatMap((rounds, s) => rounds.flatMap((r, i) => (r === kind ? [`${s + 1}-${i + 1}`] : [])));
    expect(at('augment')).toEqual(['2-1', '3-2', '4-2']);
    expect(at('carousel')).toEqual(['2-4', '3-4', '4-4', '5-4', '6-4']);
    expect(TFT_GUIDE.rounds.slice(1).map((r) => r[6])).toEqual(['krugs', 'wolves', 'raptors', 'dragon', 'elder']);
  });
});
