import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RoleRefsCounter, quantile } from '../src/aggregate/role-refs.ts';
import type { GameRecord, ParticipantRecord } from '../src/extract/game.ts';
import type { SampledTier } from '../src/config.ts';

function participant(puuid: string, tier: SampledTier | undefined, rs: ParticipantRecord['rs']): ParticipantRecord {
  return { champion: 1, role: 'MIDDLE', win: true, puuid, riotId: '', opponent: null, mates: {}, runes: [], spells: [4, 14], start: [], firstBuy: [], firstBuyT: null, majors: [], boots: null, fullBuild: [], skills: '', ...(tier ? { tier } : {}), rs };
}

const game = (platform: string, participants: ParticipantRecord[]): GameRecord => ({ id: 'X', platform, patch: '16.23', tier: 'DIAMOND', durationS: 1800, bans: [], participants });

describe('Progression references', () => {
  it('quantiles of the player means, linear between ranks', () => {
    assert.equal(quantile([1, 2, 3, 4, 5], 50), 3);
    assert.equal(quantile([1, 2, 3, 4, 5], 25), 2);
    assert.equal(quantile([0, 10], 35), 3.5);
  });

  it('population = players with 10 games in the role; tier means, Challenger + GM of the chosen platforms', () => {
    const refs = new RoleRefsCounter({ minPlayerGames: 10, minTimelineGames: 3, minTierPlayers: 1, challengerPlatforms: ['EUW1'] });
    // A (Diamond): 10 games at 6 cs/min, 2 deaths; B (Challenger EUW): 10 games at 9 cs/min, 1 death; G (Grandmaster EUW): 7 cs/min, 2 deaths;
    // C (Challenger NA): 10 games at 8 cs/min; D: 9 games only (out); E: no tier (out).
    for (let i = 0; i < 10; i++) {
      refs.add(game('EUW1', [participant('A', 'DIAMOND', { csPerMin: 6, deaths: 2 }), participant('B', 'CHALLENGER', { csPerMin: 9, deaths: 1, gold15: 6000 }), participant('G', 'GRANDMASTER', { csPerMin: 7, deaths: 2 })]));
      refs.add(game('NA1', [participant('C', 'CHALLENGER', { csPerMin: 8, deaths: 3 }), participant('E', undefined, { csPerMin: 1 })]));
      if (i < 9) refs.add(game('EUW1', [participant('D', 'GOLD', { csPerMin: 2 })]));
    }
    const file = refs.file('16.23', 'now');
    const mid = file.roles.MIDDLE!;
    assert.equal(mid.players, 4);
    const cs = mid.stats.csPerMin!;
    assert.equal(cs.q.length, 101);
    assert.equal(cs.q[0], 6);
    assert.equal(cs.q[50], 7.5);
    assert.equal(cs.q[100], 9);
    assert.deepEqual(cs.tiers, { CHALLENGER: 8.5, GRANDMASTER: 7, DIAMOND: 6 });
    assert.equal(cs.challenger, 8, 'mean of the EUW1 Challenger and Grandmaster players (B, G), not C (NA)');
    // Lower is better: the best quarter of the Challenger + GM players has the fewest deaths.
    assert.equal(mid.stats.deaths!.challengerTop, 1);
    // A timeline stat: 10 games with a timeline for B only.
    assert.equal(mid.stats.gold15!.players, 1);
    assert.deepEqual(file.samples.MIDDLE!.DIAMOND, { players: 1, games: 10, timelineGames: 0 });
    assert.equal(file.samples.MIDDLE!.CHALLENGER!.timelineGames, 10);
    assert.deepEqual(file.apexTiers, ['CHALLENGER', 'GRANDMASTER']);
  });
});
