import { isValidRiotId, parseRiotIdInput, parseRiotIdSlug, platformBySlug, riotIdSlug } from '../../core/riot/riot-id';
import {
  badgesOf,
  buildOrder,
  currentStreak,
  goldCurve,
  mvpOf,
  percentileOf,
  playedWith,
  playerTags,
  radar,
  seasonDeltas,
  skillOrder,
  strengthAndWeakness,
  summarize,
} from './profile-metrics';
import { LolMatch, LolPlayer, NormEntry, NormsFile, SeasonRow } from './profile-types';

const Q = Array.from({ length: 21 }, (_, i) => i * 5);
/** Distribution uniform from 0 to `max`: the value at percentile p is p × max / 100. */
const uniform = (max: number) => ({ mean: max / 2, q: Q.map((p) => (p * max) / 100) });
const NORM: NormEntry = {
  games: 1000,
  metrics: {
    csPerMin: uniform(10),
    dmgPerMin: uniform(2000),
    visionPerMin: uniform(4),
    goldPerMin: uniform(800),
    kp: uniform(1),
    deathsPerMin: uniform(0.4),
    objPerMin: uniform(1000),
  },
};
const NORMS: NormsFile = { patch: '26.23', generatedAt: '', quantiles: Q, tiers: { DIAMOND: { MIDDLE: NORM, TOP: NORM } } };

function row(over: Partial<SeasonRow> = {}): SeasonRow {
  // 30 minutes: cs/min 8, dmg/min 1000, vision/min 1, gold/min 400, kp 0.5, deaths/min 0.1, obj/min 500
  return { id: 'EUW1_1', q: 420, t: 0, dur: 1800, v: '16.23', c: 103, r: 'MIDDLE', w: 1, k: 5, d: 3, a: 5, cs: 240, dmg: 30000, vis: 30, gold: 12000, tk: 20, obj: 15000, ...over };
}

function player(over: Partial<LolPlayer>): LolPlayer {
  return {
    puuid: 'p',
    name: 'N',
    tag: 'EUW',
    team: 100,
    champ: 1,
    level: 18,
    role: 'MIDDLE',
    spells: [4, 14],
    runes: { primary: 8100, sub: 8000, perks: [], shards: [] },
    k: 0,
    d: 0,
    a: 0,
    cs: 0,
    gold: 0,
    dmg: 0,
    taken: 0,
    vision: 0,
    wards: 0,
    pinks: 0,
    obj: 0,
    items: [0, 0, 0, 0, 0, 0],
    trinket: 0,
    multi: 0,
    firstBlood: false,
    win: false,
    ...over,
  };
}

function match(id: string, players: LolPlayer[], remake = false): LolMatch {
  return { id, queue: 420, start: 0, duration: 1800, version: '16.23', remake, teams: [], players };
}

describe('Riot ID validation', () => {
  it('accepts Riot rules and rejects the rest', () => {
    expect(isValidRiotId({ gameName: 'Hato', tagLine: 'TUPP' })).toBeTrue();
    expect(isValidRiotId({ gameName: 'Élan Vital', tagLine: 'EUW' })).toBeTrue();
    expect(isValidRiotId({ gameName: '한국어이름', tagLine: 'KR1' })).toBeTrue();
    expect(isValidRiotId({ gameName: 'ab', tagLine: 'EUW' })).toBeFalse(); // 3 characters minimum
    expect(isValidRiotId({ gameName: 'x'.repeat(17), tagLine: 'EUW' })).toBeFalse(); // 16 maximum
    expect(isValidRiotId({ gameName: 'Hato', tagLine: 'TOOLONG' })).toBeFalse();
    expect(isValidRiotId({ gameName: 'Ha/to', tagLine: 'EUW' })).toBeFalse();
    expect(isValidRiotId({ gameName: 'Hato', tagLine: 'E-W' })).toBeFalse();
  });

  it('parses user input and URL slugs', () => {
    expect(parseRiotIdInput('  Hato #TUPP ')).toEqual({ gameName: 'Hato', tagLine: 'TUPP' });
    expect(parseRiotIdInput('Hato')).toBeNull();
    expect(parseRiotIdSlug(encodeURIComponent(riotIdSlug({ gameName: 'Le-Grand Chef', tagLine: 'EUW' })))).toEqual({
      gameName: 'Le-Grand Chef',
      tagLine: 'EUW',
    });
    expect(parseRiotIdSlug('%E0%A4%A')).toBeNull();
    expect(platformBySlug('EUW')?.id).toBe('EUW1');
    expect(platformBySlug('xx')).toBeNull();
  });
});

describe('percentiles and radar', () => {
  it('interpolates between quantiles', () => {
    expect(percentileOf(5, NORM.metrics.csPerMin.q, Q)).toBeCloseTo(50);
    expect(percentileOf(7.75, NORM.metrics.csPerMin.q, Q)).toBeCloseTo(77.5);
    expect(percentileOf(-1, NORM.metrics.csPerMin.q, Q)).toBe(0);
    expect(percentileOf(99, NORM.metrics.csPerMin.q, Q)).toBe(100);
  });

  it('scores each axis against the tier and role', () => {
    const r = radar([row(), row({ id: 'EUW1_2' })], NORMS, 'DIAMOND')!;
    expect(r.games).toBe(2);
    expect(r.scores.farm).toBeCloseTo(80); // 8 cs/min of 10
    expect(r.scores.combat).toBeCloseTo(50); // (50 + 50) / 2
    expect(r.scores.vision).toBeCloseTo(25);
    expect(r.scores.objectives).toBeCloseTo(50);
    expect(r.scores.survival).toBeCloseTo(75); // 100 − 25
    expect(r.scores.consistency).toBe(100); // mean 56 ≥ 50 in both games
    expect(strengthAndWeakness(r)).toEqual({ strength: 'consistency', weakness: 'vision' });
  });

  it('needs reference values, a tier and Summoner\'s Rift games', () => {
    expect(radar([row()], null, 'DIAMOND')).toBeNull();
    expect(radar([row()], NORMS, null)).toBeNull();
    expect(radar([row({ q: 450 })], NORMS, 'DIAMOND')).toBeNull();
    expect(radar([row({ r: 'UTILITY' })], NORMS, 'DIAMOND')).toBeNull(); // no reference values for this role
  });
});

describe('summary and tags', () => {
  it('summarizes without remakes and computes the season deltas', () => {
    const s = summarize([row(), row({ w: 0, k: 1, d: 5, a: 1 }), row({ w: 2 })]);
    expect(s.games).toBe(2);
    expect(s.wins).toBe(1);
    expect(s.kda).toBeCloseTo((3 + 3) / 4);
    expect(s.champions[0]!.games).toBe(2);
    const season = summarize([row(), row(), row(), row({ w: 0 })]);
    expect(seasonDeltas(s, season)!.winRate).toBeCloseTo(0.5 - 0.75);
  });

  it('main role at 60 %, streaks of 2, expert and vision', () => {
    const recent = [row(), row(), row({ r: 'TOP' }), row(), row({ w: 0 })];
    const tags = playerTags(recent, [], 75);
    expect(tags).toContain({ kind: 'main-role', role: 'MIDDLE' });
    expect(tags).toContain({ kind: 'win-streak', count: 4 });
    expect(tags).toContain({ kind: 'vision' });
    // 50 % of the games in one role: no main role; vision at 70 exactly: no tag
    expect(playerTags([row(), row({ r: 'TOP' })], [], 70)).toEqual([{ kind: 'win-streak', count: 2 }]);
  });

  it('streak skips remakes', () => {
    expect(currentStreak([row({ w: 0 }), row({ w: 2 }), row({ w: 0 }), row()])).toEqual({ win: false, count: 2 });
  });

  it('expert needs 20 games, 30 % of the season and over 55 % wins', () => {
    const season = [...Array.from({ length: 12 }, () => row({ c: 7 })), ...Array.from({ length: 8 }, () => row({ c: 7, w: 0 })), ...Array.from({ length: 20 }, () => row({ c: 8 }))];
    // champion 7: 20 games, 50 % of 40, 60 % wins → expert; champion 8: 20 games, 100 % wins → also eligible, first by win rate
    const tags = playerTags([], season, null);
    expect(tags.filter((t) => t.kind === 'expert').length).toBe(1);
    const tooFew = Array.from({ length: 19 }, () => row({ c: 9 }));
    expect(playerTags([], tooFew, null).some((t) => t.kind === 'expert')).toBeFalse();
    const lowWin = Array.from({ length: 20 }, (_, i) => row({ c: 9, w: i < 11 ? 1 : 0 })); // 55 % exactly
    expect(playerTags([], lowWin, null).some((t) => t.kind === 'expert')).toBeFalse();
  });
});

describe('played with, MVP and badges', () => {
  const me = (win: boolean) => player({ puuid: 'me', win, k: 10, a: 5, dmg: 30000, vision: 30, multi: 3, firstBlood: true });
  const mate = (win: boolean) => player({ puuid: 'mate', name: 'Ami', win, k: 1 });
  const enemy = player({ puuid: 'enemy', team: 200, name: 'Adv', k: 2 });

  it('lists teammates met at least twice', () => {
    const list = playedWith(
      [match('A', [me(true), mate(true), enemy]), match('B', [me(false), mate(false), enemy]), match('C', [me(true), player({ puuid: 'once', name: 'X' })])],
      'me'
    );
    expect(list.length).toBe(1);
    expect(list[0]).toEqual(jasmine.objectContaining({ puuid: 'mate', games: 2, wins: 1 }));
  });

  it('gives the MVP to the best performance score and multi-kill badges', () => {
    const m = match('A', [me(true), mate(true), enemy]);
    expect(mvpOf(m)).toBe('me');
    expect(badgesOf(m, m.players[0]!)).toEqual(['mvp', 'triple', 'first-blood']);
    expect(mvpOf(match('R', [me(true)], true))).toBeNull();
  });
});

describe('timeline', () => {
  const timeline = {
    metadata: { participants: ['a', 'me'] },
    info: {
      frames: [
        {
          timestamp: 0,
          participantFrames: { '1': { participantId: 1, totalGold: 500 }, '6': { participantId: 6, totalGold: 500 } },
          events: [
            { type: 'ITEM_PURCHASED', timestamp: 1000, participantId: 2, itemId: 1055 },
            { type: 'ITEM_PURCHASED', timestamp: 2000, participantId: 2, itemId: 2003 },
            { type: 'ITEM_PURCHASED', timestamp: 3000, participantId: 2, itemId: 2003 },
            { type: 'ITEM_UNDO', timestamp: 3500, participantId: 2, beforeId: 2003 },
            { type: 'SKILL_LEVEL_UP', timestamp: 4000, participantId: 2, skillSlot: 1, levelUpType: 'NORMAL' },
          ],
        },
        {
          timestamp: 60000,
          participantFrames: { '1': { participantId: 1, totalGold: 900 }, '6': { participantId: 6, totalGold: 700 } },
          events: [
            { type: 'ITEM_PURCHASED', timestamp: 400000, participantId: 2, itemId: 3031 },
            { type: 'SKILL_LEVEL_UP', timestamp: 70000, participantId: 2, skillSlot: 3, levelUpType: 'NORMAL' },
          ],
        },
      ],
    },
  };

  it('build order with undo, skill order and gold curve', () => {
    expect(buildOrder(timeline, 2)).toEqual([
      { minute: 0, items: [1055, 2003] },
      { minute: 6, items: [3031] },
    ]);
    expect(skillOrder(timeline, 2)).toEqual([1, 3]);
    expect(goldCurve(timeline)).toEqual([0, 200]);
  });
});
