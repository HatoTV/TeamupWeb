#!/usr/bin/env node
// Local mock of the profile endpoints (/api/lol/*) with SYNTHETIC data, to work on the profile pages without a Riot
// key: `node tools/profiles/mock-api.mjs` then `npx ng serve --proxy-config tools/profiles/proxy.conf.json`.
// Same JSON shapes as worker/riot/lol.js. Riot IDs: « Mock#TEST » (ranked Diamond), « Apex#TEST » (Challenger),
// « Fresh#TEST » (no ranked game), « Flex#TEST » (more flex than solo games), anything else → 404; « Busy#TEST » → 429.
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { handleTft } from '../../worker/riot/tft.js';
import { buildProgression, extractTimeline } from '../../src/app/LeagueOfLegends/profile/progression/progression-calc.ts';
import { LOL_ROLES, PROGRESSION_SETTINGS, STATS, STAT_KEYS } from '../../src/app/LeagueOfLegends/profile/progression/role-stats.config.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const staticDir = join(ROOT, 'public/data/lol/static');
const version = readdirSync(staticDir).sort().pop();
const core = JSON.parse(readFileSync(join(staticDir, version, 'en_US', 'core.json'), 'utf8'));
const champions = Object.keys(core.champions).map(Number);
const items = Object.entries(core.items)
  .filter(([, i]) => i.cost >= 2500)
  .map(([id]) => Number(id));
const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const NAMES = ['Pixel Doré', 'Brume Bleue', 'Loup Gris', 'Zéphyr', 'Volt Ardent', 'Ancre Noire', 'Sable Chaud', 'Lune Pâle', 'Orage Calme', 'Comète'];

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (list) => list[Math.floor(rand() * list.length)];
const int = (a, b) => Math.floor(a + rand() * (b - a + 1));
const puuidOf = (name) => (name.replace(/[^A-Za-z0-9]/g, 'x') + '_'.repeat(78)).slice(0, 78);

const ME = { gameName: 'Mock', tagLine: 'TEST' };
const mePuuid = puuidOf('MockTEST');
const mains = [champions[10], champions[20], champions[30]];

function match(i, puuid) {
  const queue = i % 7 === 6 ? 450 : i % 5 === 4 ? 440 : 420;
  const duration = int(1200, 2300);
  const meWin = rand() < 0.58;
  const players = [];
  // The mock player plays mid, and support one game in four (Progression tab: two roles).
  const meRole = i % 4 === 1 ? 4 : 2;
  for (let t = 0; t < 2; t++) {
    for (let r = 0; r < 5; r++) {
      const isMe = t === 0 && r === meRole;
      const team = t === 0 ? 100 : 200;
      const win = t === 0 ? meWin : !meWin;
      const name = isMe ? ME.gameName : NAMES[(t * 5 + r + (i % 3 === 0 && t === 0 && r === 1 ? 0 : i)) % NAMES.length];
      const k = int(0, isMe ? 12 : 9);
      players.push({
        pid: t * 5 + r + 1,
        pos: queue === 450 ? '' : ROLES[r],
        bld: int(500, 9000),
        cw: r === 4 ? int(4, 14) : int(0, 5),
        wk: r === 4 ? int(3, 12) : int(0, 6),
        puuid: isMe ? puuid : puuidOf(name),
        name,
        tag: isMe ? ME.tagLine : 'EUW',
        team,
        champ: isMe ? (queue === 450 ? pick(champions) : pick(mains)) : pick(champions),
        level: int(13, 18),
        role: queue === 450 ? '' : ROLES[r],
        spells: [4, pick([14, 12, 11, 7, 3])],
        runes: { primary: 8100, sub: 8300, perks: [8112, 8139, 8138, 8135, 8345, 8347], shards: [5008, 5008, 5001] },
        k,
        d: int(1, 9),
        a: int(2, 14),
        cs: r === 4 ? int(20, 50) : int(140, 280),
        gold: int(8000, 16000),
        dmg: int(9000, 42000),
        taken: int(12000, 35000),
        vision: r === 4 ? int(50, 90) : int(12, 45),
        wards: int(5, 20),
        pinks: int(0, 6),
        obj: int(1000, 30000),
        items: [pick(items), pick(items), pick(items), pick(items), rand() < 0.6 ? pick(items) : 0, rand() < 0.3 ? pick(items) : 0],
        trinket: 3340,
        multi: isMe ? int(1, 3) : int(0, 2),
        firstBlood: isMe && i % 4 === 0,
        win,
      });
    }
  }
  const kills = (team) => players.filter((p) => p.team === team).reduce((s, p) => s + p.k, 0);
  return {
    cv: 2,
    id: `EUW1_70000${String(1000 + i)}`,
    queue,
    start: Date.now() - (i + 1) * 3.2 * 3600_000,
    duration: i === 9 ? 200 : duration,
    version: '16.23',
    remake: i === 9,
    teams: [100, 200].map((id) => ({ id, win: id === 100 ? meWin : !meWin, kills: kills(id), towers: int(1, 11), dragons: int(0, 4), barons: int(0, 2), epic: int(1, 7) })),
    players,
  };
}

const MATCHES = Array.from({ length: 60 }, (_, i) => match(i, mePuuid));

function timeline(m) {
  const frames = [];
  const minutes = Math.floor(m.duration / 60);
  let lead = 0;
  for (let min = 0; min <= minutes; min++) {
    lead += int(-600, 700);
    const participantFrames = {};
    for (let p = 1; p <= 10; p++) {
      const jungler = p === 2 || p === 7;
      participantFrames[p] = {
        participantId: p,
        totalGold: Math.round(500 + min * 400 + (p <= 5 ? lead / 5 : -lead / 5)),
        minionsKilled: jungler || p === 5 || p === 10 ? Math.round(min * 0.6) : Math.round(min * (6.2 + (p % 3) * 0.4)),
        jungleMinionsKilled: jungler ? Math.round(min * 5) : 0,
        xp: Math.round(min * (620 + p * 9)),
      };
    }
    const events = [];
    // A few champion kills per minute, at random places of the map (the mock player dies now and then).
    for (let k = 0; k < (min > 2 ? int(0, 2) : 0); k++) {
      const killer = int(1, 10);
      const victim = rand() < 0.25 ? m.players.findIndex((x) => x.puuid === mePuuid) + 1 || int(1, 10) : int(1, 10);
      if (victim === killer || victim < 1) continue;
      const assists = rand() < 0.4 ? [] : [((killer + 1) % 5) + (killer > 5 ? 6 : 1)].filter((a) => a !== killer && a !== victim);
      events.push({ type: 'CHAMPION_KILL', timestamp: min * 60000 + int(1000, 59000), killerId: killer, victimId: victim, assistingParticipantIds: assists, position: { x: int(200, 14600), y: int(200, 14700) } });
    }
    if (min === 0) events.push({ type: 'ITEM_PURCHASED', timestamp: 2000, participantId: 3, itemId: 1056 }, { type: 'ITEM_PURCHASED', timestamp: 2100, participantId: 3, itemId: 2003 });
    if (min > 0 && min % 6 === 0) events.push({ type: 'ITEM_PURCHASED', timestamp: min * 60000 + 1000, participantId: 3, itemId: pick(items) });
    if (min < 18) events.push({ type: 'SKILL_LEVEL_UP', timestamp: min * 60000 + 500, participantId: 3, skillSlot: [1, 2, 3, 1, 1, 4, 1, 3, 1, 3, 4, 3, 3, 2, 2, 4, 2, 2][min], levelUpType: 'NORMAL' });
    frames.push({ timestamp: min * 60000, participantFrames, events });
  }
  return { metadata: { matchId: m.id, participants: m.players.map((p) => p.puuid) }, info: { frames } };
}

// Timelines « stored » by /api/lol/timelines (the first opening of the Progression tab downloads them).
const STORED_TIMELINES = new Set();
const TIMELINES = new Map(MATCHES.map((m) => [m.id, extractTimeline(timeline(m), m.id)]));

/** Synthetic references of the Progression tab (the real ones: tools/lol-stats/src/aggregate/role-refs.ts). */
const REF_BASE = {
  csPerMin: [6.5, 3], gold15: [5500, 1200], dmgPerMin: [650, 350], dmgShare: [0.22, 0.1], kp: [0.5, 0.2], deaths: [5.5, 3],
  buildingsPerMin: [120, 100], soloKills: [0.8, 0.8], ka15: [3, 2.5], epicShare: [0.5, 0.3], visionPerMin: [1, 0.6], cs10: [65, 25],
  goldPerMin: [420, 120], ctrlWards: [3, 3], wardsKilled: [3, 3], deaths15: [1.4, 1.2],
};
const LADDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const REFS = {
  patch: '16.23',
  patches: {},
  generatedAt: new Date().toISOString(),
  quantiles: Array.from({ length: 101 }, (_, i) => i),
  challengerPlatforms: ['EUW1', 'KR'],
  apexTiers: ['CHALLENGER', 'GRANDMASTER'],
  roles: Object.fromEntries(
    LOL_ROLES.map((role) => [
      role,
      {
        players: 4000,
        stats: Object.fromEntries(
          STAT_KEYS.map((k) => {
            let [m, w] = REF_BASE[k];
            if (k === 'visionPerMin' && role === 'UTILITY') [m, w] = [2.2, 1.2];
            const lower = STATS[k].lowerIsBetter;
            const tierMean = (i) => Math.round(m * (lower ? 1.25 - i * 0.05 : 0.75 + i * 0.05) * 1000) / 1000;
            return [k, { q: Array.from({ length: 101 }, (_, p) => Math.max(0, Math.round((m + ((p - 50) / 50) * w) * 1000) / 1000)), players: 4000, tiers: Object.fromEntries(LADDER.map((t, i) => [t, tierMean(i)])), challenger: tierMean(9), challengerTop: tierMean(11) }];
          })
        ),
      },
    ])
  ),
  samples: {},
};

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

let lastRefresh = 0;

// Synthetic reference values (the real ones: public/data/lol/norms/{patch}.json from tools/lol-stats).
const Q = Array.from({ length: 21 }, (_, i) => i * 5);
const spread = (mean, width) => ({ mean, q: Q.map((p) => Math.max(0, Math.round((mean + ((p - 50) / 50) * width) * 100) / 100)) });
const entry = { games: 5000, metrics: { csPerMin: spread(7.2, 3), dmgPerMin: spread(760, 400), visionPerMin: spread(1, 0.6), goldPerMin: spread(421, 120), kp: spread(0.52, 0.25), deathsPerMin: spread(0.17, 0.12), objPerMin: spread(400, 300) } };
const NORMS = { patch: '26.23', generatedAt: new Date().toISOString(), quantiles: Q, tiers: Object.fromEntries(['DIAMOND', 'EMERALD', 'CHALLENGER'].map((t) => [t, Object.fromEntries(ROLES.map((r) => [r, entry]))])) };

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.searchParams;
  if (url.pathname.startsWith('/data/lol/norms/')) return send(res, 200, NORMS);
  if (url.pathname === '/data/lol/refs/index.json') return send(res, 200, { patches: ['16.23'] });
  if (url.pathname.startsWith('/data/lol/refs/')) return send(res, 200, REFS);
  if (url.pathname.startsWith('/data/tft/fixtures/')) {
    const file = join(ROOT, 'tools/tft-fixtures-site', decodeURIComponent(url.pathname.replace('/data/tft/fixtures/', '')));
    if (!existsSync(file)) return send(res, 404, {});
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(readFileSync(file));
  }
  // TFT: the Worker's own code on the fixtures (npm run tft:pipeline -- --source=fixtures).
  if (url.pathname.startsWith('/api/tft/')) {
    const fix = join(ROOT, 'tools/tft-fixtures-site/riot');
    const env = {
      TFT_RIOT_API_ENABLED: 'true',
      TFT_DATA_SOURCE: 'fixtures',
      DEPLOY_ENV: 'local',
      ASSETS: {
        fetch: async (r) => {
          const file = join(fix, decodeURIComponent(new URL(r.url).pathname.replace('/data/tft/fixtures/riot/', '')));
          return existsSync(file) ? new Response(readFileSync(file)) : new Response('', { status: 404 });
        },
      },
    };
    handleTft(new Request(`http://localhost${req.url}`), env, { waitUntil: () => {} }, url.pathname.split('/').pop()).then(async (r) => {
      res.writeHead(r.status, { 'Content-Type': 'application/json' });
      res.end(await r.text());
    });
    return;
  }
  const endpoint = url.pathname.replace('/api/lol/', '');
  setTimeout(() => {
    switch (endpoint) {
      case 'profile': {
        const id = decodeURIComponent(p.get('id') ?? '').toLowerCase();
        if (id === 'busy-test') return send(res, 429, { error: 'busy', retryAfter: 8 }, { 'Retry-After': '8' });
        if (!['mock-test', 'apex-test', 'fresh-test', 'flex-test'].includes(id)) return send(res, 404, { error: 'not-found' });
        if (p.get('refresh') === '1') {
          const wait = Math.ceil((lastRefresh + 120_000 - Date.now()) / 1000);
          if (wait > 0) return send(res, 429, { error: 'too-soon', retryAfter: wait });
          lastRefresh = Date.now();
        }
        const apex = id === 'apex-test';
        const fresh = id === 'fresh-test';
        const flex = id === 'flex-test';
        return send(res, 200, {
          region: p.get('region'),
          platform: 'EUW1',
          account: { puuid: mePuuid, gameName: fresh ? 'Fresh' : apex ? 'Apex' : flex ? 'Flex' : 'Mock', tagLine: 'TEST' },
          summoner: { level: 412, icon: 6 },
          ranked: fresh
            ? { solo: null, flex: null }
            : flex
              ? { solo: { tier: 'SILVER', rank: 'II', lp: 65, wins: 5, losses: 8 }, flex: { tier: 'EMERALD', rank: 'II', lp: 56, wins: 256, losses: 234 } }
              : {
                solo: apex ? { tier: 'CHALLENGER', rank: 'I', lp: 1432, wins: 210, losses: 160 } : { tier: 'DIAMOND', rank: 'II', lp: 64, wins: 142, losses: 118 },
                flex: { tier: 'EMERALD', rank: 'I', lp: 23, wins: 31, losses: 22 },
              },
          live: apex ? null : { start: Date.now() - 14 * 60000, queue: 420 },
          updatedAt: Date.now() - 3 * 60000,
          refreshAvailableAt: lastRefresh ? lastRefresh + 120_000 : Date.now() - 1,
        });
      }
      case 'match-ids': {
        const q = { all: null, solo: 420, flex: 440, aram: 450 }[p.get('queue') ?? 'all'];
        const start = Number(p.get('start')) || 0;
        const list = MATCHES.filter((m) => !q || m.queue === q).slice(start, start + 20);
        return send(res, 200, { ids: list.map((m) => m.id) });
      }
      case 'matches': {
        const ids = (p.get('ids') ?? '').split(',');
        return send(res, 200, { matches: MATCHES.filter((m) => ids.includes(m.id)), missing: [], retryAfter: null });
      }
      case 'season':
        return send(res, 200, {
          season: 16,
          rows: MATCHES.map((m) => {
            const me = m.players.find((x) => x.puuid === mePuuid);
            const tk = m.players.filter((x) => x.team === me.team).reduce((s, x) => s + x.k, 0);
            return { id: m.id, q: m.queue, t: m.start, dur: m.duration, v: m.version, c: me.champ, r: me.role, w: m.remake ? 2 : me.win ? 1 : 0, k: me.k, d: me.d, a: me.a, cs: me.cs, dmg: me.dmg, vis: me.vision, gold: me.gold, tk, obj: me.obj };
          }),
        });
      case 'masteries':
        return send(res, 200, { masteries: champions.slice(0, 18).map((c, i) => ({ champ: c, level: Math.max(1, 30 - i * 2), points: 400000 - i * 21000, last: Date.now() - i * 86400000 })) });
      case 'live': {
        const live = MATCHES[0];
        return send(res, 200, {
          inGame: true,
          gameId: 1,
          queue: 420,
          start: Date.now() - 14 * 60000,
          players: live.players.map((pl, i) => ({
            puuid: pl.puuid,
            riotId: `${pl.name}#${pl.tag}`,
            team: pl.team,
            champ: pl.champ,
            spells: pl.spells,
            perks: { ids: [8112, 8139], primary: 8100, sub: 8300 },
            bot: false,
            rank: i % 4 === 3 ? null : { tier: pick(['DIAMOND', 'EMERALD', 'MASTER']), rank: 'II', lp: int(0, 99), wins: 50, losses: 40 },
          })),
        });
      }
      case 'ladder':
        return send(res, 200, { position: 37 });
      case 'timelines': {
        const ids = (p.get('ids') ?? '').split(',').slice(0, 5);
        for (const id of ids) STORED_TIMELINES.add(id);
        return send(res, 200, { done: ids, missing: [], retryAfter: null });
      }
      case 'progression': {
        const q = p.get('queue') === 'flex' ? 440 : 420;
        const period = p.get('period') === 'season' ? 'season' : Number(p.get('period') ?? 20);
        const rows = MATCHES.filter((m) => m.queue === q).map((m) => {
          const me = m.players.find((x) => x.puuid === mePuuid);
          return { id: m.id, q, t: m.start, dur: m.duration, w: m.remake ? 2 : me.win ? 1 : 0, r: me.role };
        });
        const source = (m) => ({ id: m.id, match: m, timeline: STORED_TIMELINES.has(m.id) ? TIMELINES.get(m.id) : null });
        const games = MATCHES.filter((m) => m.queue === q);
        const periodGames = (period === 'season' ? games : games.slice(0, period)).map(source);
        const role = p.get('role');
        const data = buildProgression({ puuid: mePuuid, period: periodGames, season: games.map(source), rows, role: role || null, minMatchupGames: 2, sessionGapMs: PROGRESSION_SETTINGS.sessionGapMs });
        return send(res, 200, { queue: q === 440 ? 'flex' : 'solo', period, capped: null, ...data });
      }
      case 'timeline': {
        const m = MATCHES.find((x) => x.id === p.get('id'));
        return m ? send(res, 200, timeline(m)) : send(res, 404, { error: 'not-found' });
      }
      default:
        return send(res, 404, { error: 'not-found' });
    }
  }, 150);
}).listen(8788, () => console.log('mock profile API on http://localhost:8788 (synthetic data)'));
