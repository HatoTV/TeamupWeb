// Tests of the Progression tab: formulas (progression-calc.ts) on two real recorded games (fixtures/progression-*.json,
// hand-computed values), exclusions, lane opponents, sessions, compact format 2 and the Worker endpoints.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  buildProgression,
  constance,
  exclusionOf,
  extractTimeline,
  gameStats,
  laneGame,
  laneOpponent,
  matchups,
} from '../../src/app/LeagueOfLegends/profile/progression/progression-calc.ts';
import { compactLolMatch } from '../riot/lol-compact.js';
import { handleLol } from '../riot/lol.js';

const KEY = 'RGAPI-test-key-never-printed';
const fixture = (n) => JSON.parse(readFileSync(new URL(`./fixtures/progression-${n}.json`, import.meta.url), 'utf8'));

/** A small hand-made match-v5 DTO: 2 × 5 players, 30 minutes. */
function dto({ duration = 1800, remake = false, positions = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] } = {}) {
  const participants = [];
  for (let i = 0; i < 10; i++) {
    const team = i < 5 ? 100 : 200;
    participants.push({
      participantId: i + 1,
      puuid: `P${i + 1}`.padEnd(78, 'x'),
      teamId: team,
      championId: 100 + i,
      teamPosition: positions[i % 5],
      individualPosition: positions[i % 5],
      kills: i === 2 ? 6 : 1,
      deaths: i === 2 ? 3 : 2,
      assists: i === 2 ? 4 : 2,
      totalMinionsKilled: 200,
      neutralMinionsKilled: 10,
      goldEarned: 12000,
      totalDamageDealtToChampions: i === 2 ? 30000 : 10000,
      visionScore: 30,
      damageDealtToBuildings: 4500,
      detectorWardsPlaced: 3,
      wardsKilled: 5,
      win: team === 100,
      gameEndedInEarlySurrender: remake,
      perks: { styles: [], statPerks: {} },
    });
  }
  return {
    metadata: { matchId: 'EUW1_7000000001' },
    info: {
      queueId: 420,
      gameDuration: duration,
      gameStartTimestamp: 1_000_000,
      gameVersion: '16.23.1',
      teams: [
        { teamId: 100, win: true, objectives: { champion: { kills: 10 }, dragon: { kills: 3 }, baron: { kills: 1 }, riftHerald: { kills: 1 }, horde: { kills: 3 } } },
        { teamId: 200, win: false, objectives: { champion: { kills: 9 }, dragon: { kills: 1 }, baron: { kills: 0 }, riftHerald: { kills: 0 }, horde: { kills: 3 } } },
      ],
      participants,
    },
  };
}

/** Timeline: frames 10 and 15, three kills (one solo kill of the mid before 15:00, one assist, one death). */
function timeline() {
  const pf = (minute) =>
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), { participantId: i + 1, totalGold: 500 + minute * 300 + i, minionsKilled: minute * 7, jungleMinionsKilled: i === 1 ? minute * 4 : 0, xp: minute * 600 }]));
  const frames = Array.from({ length: 31 }, (_, m) => ({ timestamp: m * 60000, events: [] }));
  frames[10].participantFrames = pf(10);
  frames[15].participantFrames = pf(15);
  frames[6].events.push({ type: 'CHAMPION_KILL', timestamp: 360000, killerId: 3, victimId: 8, assistingParticipantIds: [], position: { x: 7000, y: 7000 } });
  frames[12].events.push({ type: 'CHAMPION_KILL', timestamp: 720000, killerId: 2, victimId: 9, assistingParticipantIds: [3], position: { x: 5000, y: 9000 } });
  frames[14].events.push({ type: 'CHAMPION_KILL', timestamp: 840000, killerId: 8, victimId: 3, assistingParticipantIds: [7], position: { x: 6000, y: 6500 } });
  frames[20].events.push({ type: 'CHAMPION_KILL', timestamp: 1200000, killerId: 3, victimId: 10, assistingParticipantIds: [], position: { x: 9000, y: 2000 } });
  frames[20].events.push({ type: 'ITEM_PURCHASED', timestamp: 1200500, participantId: 3, itemId: 1001 });
  return { metadata: { matchId: 'EUW1_7000000001' }, info: { frames } };
}

const MID = 'P3'.padEnd(78, 'x');

test('compact format 2: participantId, raw teamPosition, buildings, control wards, wards killed, epic objectives', () => {
  const m = compactLolMatch(dto());
  assert.equal(m.cv, 2);
  const p = m.players[2];
  assert.deepEqual([p.pid, p.pos, p.bld, p.cw, p.wk], [3, 'MIDDLE', 4500, 3, 5]);
  assert.deepEqual(m.teams.map((t) => t.epic), [8, 4]); // 3 + 1 + 1 + 3, 1 + 0 + 0 + 3
  const old = dto();
  delete old.info.participants[2].damageDealtToBuildings;
  delete old.info.teams[0].objectives;
  const m2 = compactLolMatch(old);
  assert.equal(m2.players[2].bld, undefined, 'missing field stays missing (the stat is ignored for this game)');
  assert.equal(m2.teams[0].epic, undefined);
});

test('formulas of every stat on a hand-made game', () => {
  const m = compactLolMatch(dto());
  const tl = extractTimeline(timeline(), 'EUW1_7000000001');
  assert.deepEqual(tl.frames['10'][2], [500 + 10 * 300 + 2, 70, 6000]);
  assert.equal(tl.kills.length, 4, 'champion kills only');
  const s = gameStats(m, tl, MID).stats;
  // 30 minutes: cs 210 → 7/min; damage 30000 → 1000/min; team damage 30000 + 4 × 10000 = 70000.
  assert.equal(s.csPerMin, 7);
  assert.equal(s.dmgPerMin, 1000);
  assert.equal(s.dmgShare, 30000 / 70000);
  assert.equal(s.kp, (6 + 4) / (6 + 4 * 1)); // team kills = 6 + 1 × 4 = 10
  assert.equal(s.deaths, 3);
  assert.equal(s.buildingsPerMin, 150);
  assert.equal(s.visionPerMin, 1);
  assert.equal(s.goldPerMin, 400);
  assert.equal(s.ctrlWards, 3);
  assert.equal(s.wardsKilled, 5);
  assert.equal(s.epicShare, 8 / 12);
  assert.equal(s.gold15, 500 + 15 * 300 + 2);
  assert.equal(s.cs10, 70);
  assert.equal(s.soloKills, 2, 'the 6:00 and 20:00 kills had no assist');
  assert.equal(s.ka15, 2, 'kill at 6:00 + assist at 12:00');
  assert.equal(s.deaths15, 1);
});

test('exclusions: remake, empty position, « at 15 min » stats of a short game', () => {
  assert.equal(exclusionOf(compactLolMatch(dto({ remake: true })), MID), 'remake');
  assert.equal(gameStats(compactLolMatch(dto({ remake: true })), null, MID), null);
  assert.equal(exclusionOf(compactLolMatch(dto({ positions: ['TOP', 'JUNGLE', '', 'BOTTOM', 'UTILITY'] })), MID), 'position');
  const short = gameStats(compactLolMatch(dto({ duration: 14 * 60 })), extractTimeline(timeline(), 'EUW1_7000000001'), MID).stats;
  assert.equal(short.gold15, undefined);
  assert.equal(short.ka15, undefined);
  assert.equal(short.deaths15, undefined);
  assert.equal(short.cs10, 70, 'the 10-minute stat stays');
  // No timeline: the timeline stats are ignored, never 0.
  const noTl = gameStats(compactLolMatch(dto()), null, MID).stats;
  assert.equal(noTl.soloKills, undefined);
  assert.equal(noTl.csPerMin, 7);
});

test('lane opponent: same teamPosition in the other team (jungler against jungler)', () => {
  const m = compactLolMatch(dto());
  assert.equal(laneOpponent(m, MID).champ, 107);
  assert.equal(laneOpponent(m, 'P2'.padEnd(78, 'x')).champ, 106);
  const lane = laneGame(m, extractTimeline(timeline(), 'EUW1_7000000001'), MID);
  assert.deepEqual(lane.at15, [2 - 7, 0, 0]); // gold 500 + 4500 + 2 vs + 7
  assert.equal(lane.opponent, 107);
  const list = matchups([lane, lane, { ...lane, win: false, at15: null }], 2);
  assert.deepEqual(list, [{ champ: 107, mine: 102, games: 3, wins: 2, gold15: -5, goldGames: 2 }]);
});

test('sessions: places in the session, after 2 losses, by duration', () => {
  const H = 3600_000;
  const rows = [
    { t: 0, dur: 1500, w: 0 }, // session 1, 1st (25:00 → 25 to 35 min)
    { t: 1500_000 + 10 * 60_000, dur: 1200, w: 0 }, // 10 min later: 2nd
    { t: 2 * H, dur: 2400, w: 1 }, // 2 h later: new session, 1st; after 2 losses
    { t: 2 * H + 2400_000 + 60_000, dur: 1000, w: 2 }, // remake: left out
    { t: 2 * H + 2400_000 + 5 * 60_000, dur: 1800, w: 1 }, // 2nd
  ];
  const c = constance(rows);
  assert.deepEqual(c.overall, { games: 4, wins: 2 });
  assert.deepEqual(c.byPlace, [{ games: 2, wins: 1 }, { games: 2, wins: 1 }, { games: 0, wins: 0 }, { games: 0, wins: 0 }]);
  assert.deepEqual(c.afterTwoLosses, { games: 1, wins: 1 });
  assert.deepEqual(c.byDuration, [{ games: 1, wins: 0 }, { games: 2, wins: 1 }, { games: 1, wins: 1 }]);
});

test('two real ranked games (recorded fixtures): formulas against hand-computed values', () => {
  for (const [n, expected] of [
    [1, REAL_1],
    [2, REAL_2],
  ]) {
    const { match: m, timeline: raw } = fixture(n); // compact match (format 2) as stored by the Worker, raw timeline
    const tl = extractTimeline(raw, m.id);
    for (const [puuid, values] of Object.entries(expected)) {
      const s = gameStats(m, tl, puuid).stats;
      assert.equal(Object.keys(values).length, 16, 'every stat checked');
      for (const [k, v] of Object.entries(values)) assert.ok(Math.abs(s[k] - v) < 1e-9, `game ${n} ${k}: ${s[k]} ≠ ${v}`);
    }
  }
});

// ---------- Endpoints ----------

function memoryR2() {
  const map = new Map();
  return {
    map,
    get: async (k) => (map.has(k) ? { json: async () => JSON.parse(map.get(k).body) } : null),
    head: async (k) => (map.has(k) ? {} : null),
    put: async (k, body, opts) => void map.set(k, { body, meta: opts?.customMetadata }),
    list: async ({ prefix }) => ({ objects: [...map].filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, customMetadata: v.meta })), truncated: false }),
  };
}

function memoryCache() {
  const map = new Map();
  return {
    match: async (k) => (map.has(String(k)) ? new Response(map.get(String(k))) : undefined),
    put: async (k, r) => map.set(String(k), await r.text()),
    delete: async (k) => map.delete(String(k)),
  };
}

const call = (path, env) => {
  const url = new URL(`https://www.teamupp.eu${path}`);
  return handleLol(new Request(url), env, { waitUntil: () => {} }, url.pathname.split('/').pop());
};

test('endpoints: the page fetches the missing timelines, then the server computes from the caches', async () => {
  globalThis.caches = { default: memoryCache() };
  const PROFILES = memoryR2();
  const env = { RIOT_API_KEY: KEY, PROFILES };
  const original = globalThis.fetch;
  let riotCalls = 0;
  try {
    const m = compactLolMatch(dto());
    await PROFILES.put('lol/m/EUW1_7000000001.json', JSON.stringify(m));
    await PROFILES.put(`lol/p/EUW1/${MID}/EUW1_7000000001`, '', { customMetadata: { r: JSON.stringify({ id: 'EUW1_7000000001', q: 420, t: 1_000_000, dur: 1800, v: '16.23', r: 'MIDDLE', w: 1 }) } });
    globalThis.fetch = async (url) => {
      riotCalls++;
      const u = String(url);
      if (u.includes('/ids?')) return Response.json(['EUW1_7000000001']);
      if (u.endsWith('/timeline')) return Response.json(timeline());
      return new Response('{}', { status: 500 });
    };
    assert.equal((await call(`/api/lol/progression?region=euw&puuid=${MID}&queue=ranked`, env)).status, 400);
    const first = await (await call(`/api/lol/progression?region=euw&puuid=${MID}&queue=solo&period=20`, env)).json();
    assert.equal(first.role, 'MIDDLE');
    assert.equal(first.games, 1);
    assert.deepEqual(first.missing, { matches: [], timelines: ['EUW1_7000000001'] });
    assert.equal(first.stats.csPerMin.mean, 7);
    assert.equal(first.stats.gold15, undefined);

    const tl = await (await call('/api/lol/timelines?region=euw&ids=EUW1_7000000001', env)).json();
    assert.deepEqual(tl, { done: ['EUW1_7000000001'], missing: [], retryAfter: null });
    assert.equal(JSON.parse(PROFILES.map.get('lol/t/EUW1_7000000001.json').body).tv, 1, 'extract stored permanently');
    const calls = riotCalls;
    await call('/api/lol/timelines?region=euw&ids=EUW1_7000000001', env);
    assert.equal(riotCalls, calls, 'a stored timeline is not fetched again');

    const second = await (await call(`/api/lol/progression?region=euw&puuid=${MID}&queue=solo&period=20`, env)).json();
    assert.deepEqual(second.missing, { matches: [], timelines: [] });
    assert.equal(second.stats.gold15.mean, 5002);
    assert.equal(second.deaths.length, 1);
    assert.ok(!JSON.stringify(second).includes(KEY));
    const third = await (await call(`/api/lol/progression?region=euw&puuid=${MID}&queue=solo&period=20`, env)).json();
    assert.equal(third.cached, true, 'complete result cached per profile');

    // An older compact match (format 1) is listed as missing: the page loads it again through /api/lol/matches.
    const v1 = { ...m };
    delete v1.cv;
    await PROFILES.put('lol/m/EUW1_7000000001.json', JSON.stringify(v1));
    const season = await (await call(`/api/lol/progression?region=euw&puuid=${MID}&queue=solo&period=season&role=TOP`, env)).json();
    assert.deepEqual(season.missing.matches, ['EUW1_7000000001']);
  } finally {
    globalThis.fetch = original;
    delete globalThis.caches;
  }
});

test('buildProgression: role counts, default role, indicative sample', () => {
  const games = [dto(), dto({ positions: ['MIDDLE', 'JUNGLE', 'TOP', 'BOTTOM', 'UTILITY'] })].map((d, i) => {
    const m = compactLolMatch(d);
    m.id = `EUW1_${i}`;
    return { id: m.id, match: m, timeline: null };
  });
  const d = buildProgression({ puuid: MID, period: [...games, games[0]], season: [], rows: [], role: null, minMatchupGames: 5, sessionGapMs: 1800_000 });
  assert.deepEqual(d.roles, { TOP: 1, JUNGLE: 0, MIDDLE: 2, BOTTOM: 0, UTILITY: 0 });
  assert.equal(d.role, 'MIDDLE');
  assert.equal(d.games, 2);
  assert.equal(d.series.length, 2);
});

// Hand-computed from the raw fields of the recorded games (tools/profiles/progression-fixtures.mjs, 2026-12-02).
// Game 1: jungler, participant 7, 34:00 (2040 s). Kills at 4:06, 6:24, 9:41 (no assist), 8:54 (assisted), 12:30
// (no assist), then later; assists at 11:49, 12:00, 13:45, 13:49; first death at 13:45.
const REAL_1 = {
  ['FIXTURE_P1_07'.padEnd(78, 'x')]: {
    csPerMin: 233 / 34,
    dmgPerMin: 32606 / 34,
    dmgShare: 32606 / (18404 + 32606 + 25896 + 51377 + 19171),
    kp: (14 + 9) / (4 + 14 + 9 + 18 + 7),
    deaths: 9,
    buildingsPerMin: 6025 / 34,
    visionPerMin: 32 / 34,
    goldPerMin: 18053 / 34,
    ctrlWards: 1,
    wardsKilled: 6,
    epicShare: 5 / (5 + 5),
    gold15: 7877,
    cs10: 7 + 72,
    soloKills: 4,
    ka15: 5 + 4,
    deaths15: 1,
  },
};
// Game 2: top laner, participant 6, 27:45 (1665 s). Two kills after 15:00, both assisted; no assist; deaths at 26:23
// and 27:41.
const REAL_2 = {
  ['FIXTURE_P2_06'.padEnd(78, 'x')]: {
    csPerMin: 193 / 27.75,
    dmgPerMin: 8167 / 27.75,
    dmgShare: 8167 / (8167 + 13329 + 15669 + 22410 + 11038),
    kp: (2 + 0) / (2 + 1 + 8 + 11 + 4),
    deaths: 2,
    buildingsPerMin: 2077 / 27.75,
    visionPerMin: 15 / 27.75,
    goldPerMin: 8639 / 27.75,
    ctrlWards: 0,
    wardsKilled: 0,
    epicShare: 2 / (7 + 2),
    gold15: 3939,
    cs10: 49,
    soloKills: 0,
    ka15: 0,
    deaths15: 0,
  },
};
