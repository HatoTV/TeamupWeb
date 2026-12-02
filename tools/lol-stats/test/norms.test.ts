import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NormsCounter, metricsOf } from '../src/aggregate/norms.ts';
import type { GameRecord, ParticipantRecord } from '../src/extract/game.ts';

const perf = (cs: number, d: number) => ({ cs, dmg: 30_000, vis: 30, gold: 12_000, k: 5, d, a: 5, tk: 20, obj: 3000 });

function game(values: Array<[number, number]>): GameRecord {
  return {
    id: 'EUW1_1',
    platform: 'EUW1',
    patch: '26.23',
    tier: 'DIAMOND',
    durationS: 1800,
    bans: [],
    participants: values.map(([cs, d]) => ({ role: 'MIDDLE', perf: perf(cs, d) }) as unknown as ParticipantRecord),
  };
}

test('metricsOf: per-minute values and kill participation', () => {
  const m = metricsOf(perf(240, 3), 1800);
  assert.equal(m.csPerMin, 8);
  assert.equal(m.dmgPerMin, 1000);
  assert.equal(m.kp, 0.5);
  assert.equal(m.deathsPerMin, 0.1);
});

test('NormsCounter: quantiles, mean and minimum sample', () => {
  const counter = new NormsCounter();
  // cs/min 1 … 10 (cs = 30 × i over 30 minutes)
  counter.add(game(Array.from({ length: 10 }, (_, i) => [30 * (i + 1), 1] as [number, number])));
  const low = counter.file('26.23', 20);
  assert.deepEqual(low.tiers, {}, 'under the minimum sample: nothing published');
  const file = counter.file('26.23', 10);
  const mid = file.tiers.DIAMOND!.MIDDLE!;
  assert.equal(mid.games, 10);
  assert.equal(mid.metrics.csPerMin.mean, 5.5);
  assert.equal(mid.metrics.csPerMin.q[0], 1.03); // middle of the bin of 1.0
  assert.equal(mid.metrics.csPerMin.q[20], 10.03);
  assert.ok(mid.metrics.csPerMin.q[10]! >= 5 && mid.metrics.csPerMin.q[10]! <= 6.1);
});

test('NormsCounter: participants without performance data are ignored', () => {
  const counter = new NormsCounter();
  const g = game([[200, 1]]);
  delete (g.participants[0] as { perf?: unknown }).perf;
  counter.add(g);
  assert.equal(counter.size, 0);
});
