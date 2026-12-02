// Tests of the profile back end (node --test worker/test/): Riot queue, client (429, errors), validation,
// exclusion list, « Update » limit. Run by `npm run test:worker` (part of `npm run check`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RiotLimiter, parseLimits } from '../riot-gate/limiter.js';
import { RiotError, riotGet } from '../riot/client.js';
import { isExcluded, sha256 } from '../riot/http.js';
import { compactLolMatch, ownerRow } from '../riot/lol-compact.js';
import { handleLol } from '../riot/lol.js';

const KEY = 'RGAPI-test-key-never-printed';

test('limiter: parses the Riot headers and keeps a margin', () => {
  assert.deepEqual(parseLimits('500:10,30000:600'), [
    { limit: 500, seconds: 10 },
    { limit: 30000, seconds: 600 },
  ]);
  assert.equal(parseLimits(''), null);
  const l = new RiotLimiter();
  l.report({ appLimit: '25:1,1000:120', appCount: '0:1,0:120', status: 200 }, 0);
  for (let i = 0; i < 24; i++) assert.equal(l.acquire(1, 'm', 10).ok, true);
  const tenth = l.acquire(1, 'm', 10);
  assert.equal(tenth.ok, false, '96 % of 25 per second reached');
  assert.ok(tenth.waitMs > 0 && tenth.waitMs <= 1000);
  assert.equal(l.acquire(1, 'm', 1100).ok, true, 'next second');
});

test('limiter: counts the calls of the other users of the key (collector)', () => {
  const l = new RiotLimiter();
  l.report({ appLimit: '500:10,30000:600', appCount: '479:10,1000:600', status: 200 }, 0);
  assert.equal(l.acquire(1, 'm', 5).ok, true); // 480 ≤ 96 % of 500
  assert.equal(l.acquire(1, 'm', 6).ok, false); // 481
});

test('limiter: a 429 blocks until Retry-After (application) or only the method', () => {
  const l = new RiotLimiter();
  l.report({ status: 429, retryAfter: 3, limitType: 'application' }, 1000);
  assert.deepEqual(l.acquire(1, 'x', 2000), { ok: false, waitMs: 2000 });
  assert.equal(l.acquire(1, 'x', 4001).ok, true);
  l.report({ status: 429, retryAfter: 5, limitType: 'method', method: 'match' }, 10_000);
  assert.equal(l.acquire(1, 'match', 11_000).ok, false);
  assert.equal(l.acquire(1, 'league', 11_000).ok, true);
});

function fakeFetch(responses, calls = []) {
  return async (url, init) => {
    calls.push({ url, token: init.headers['X-Riot-Token'] });
    const r = responses.shift();
    return new Response(r.body === undefined ? '{}' : JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers ?? {} });
  };
}

test('client: sends the key in the header only, parses JSON', async () => {
  const calls = [];
  const out = await riotGet({ RIOT_API_KEY: KEY }, { host: 'euw1', path: '/x', method: 'm', fetcher: fakeFetch([{ body: { a: 1 } }], calls) });
  assert.deepEqual(out, { a: 1 });
  assert.equal(calls[0].url, 'https://euw1.api.riotgames.com/x');
  assert.equal(calls[0].token, KEY);
});

test('client: 429 waits Retry-After once then retries; a long Retry-After answers busy', async () => {
  const calls = [];
  const out = await riotGet(
    { RIOT_API_KEY: KEY },
    { host: 'euw1', path: '/x', method: 'm', fetcher: fakeFetch([{ status: 429, headers: { 'Retry-After': '1' } }, { body: [1] }], calls) }
  );
  assert.deepEqual(out, [1]);
  assert.equal(calls.length, 2);
  await assert.rejects(
    riotGet({ RIOT_API_KEY: KEY }, { host: 'euw1', path: '/x', method: 'm', fetcher: fakeFetch([{ status: 429, headers: { 'Retry-After': '30' } }]) }),
    (e) => e instanceof RiotError && e.code === 'busy' && e.retryAfter === 30 && e.status === 429 && !String(e.message).includes(KEY)
  );
});

test('client: errors 404, 403 (no TFT access yet), 5xx and missing key', async () => {
  const get = (status) => riotGet({ RIOT_API_KEY: KEY }, { host: 'euw1', path: '/x', method: 'm', fetcher: fakeFetch([{ status }]) });
  await assert.rejects(get(404), (e) => e.code === 'not-found' && e.status === 404);
  await assert.rejects(get(403), (e) => e.code === 'forbidden' && e.status === 503);
  await assert.rejects(get(500), (e) => e.code === 'unavailable');
  await assert.rejects(riotGet({}, { host: 'euw1', path: '/x', method: 'm' }), (e) => e.code === 'no-key');
});

test('client: waits in the queue, then answers busy when the wait is too long', async () => {
  let n = 0;
  const gate = { acquire: async () => (n++ === 0 ? { ok: false, waitMs: 10 } : { ok: true }), report: async () => {} };
  const env = { RIOT_API_KEY: KEY, RIOT_GATE: { idFromName: (h) => h, get: () => gate } };
  assert.deepEqual(await riotGet(env, { host: 'euw1', path: '/x', method: 'm', fetcher: fakeFetch([{ body: 1 }]) }), 1);
  const slow = { acquire: async () => ({ ok: false, waitMs: 5000 }), report: async () => {} };
  await assert.rejects(
    riotGet({ RIOT_API_KEY: KEY, RIOT_GATE: { idFromName: (h) => h, get: () => slow } }, { host: 'euw1', path: '/x', method: 'm' }),
    (e) => e.code === 'busy' && e.retryAfter === 5
  );
});

test('exclusion list: by PUUID or by Riot ID key, hashed', async () => {
  const list = [await sha256('hato#tupp')];
  assert.equal(await isExcluded({ riotIdKey: 'hato#tupp' }, list), true);
  assert.equal(await isExcluded({ riotIdKey: 'other#euw', puuid: 'p' }, list), false);
  assert.equal(await isExcluded({ riotIdKey: 'hato#tupp' }, []), false);
});

const MATCH = {
  metadata: { matchId: 'EUW1_7000000001' },
  info: {
    queueId: 420,
    gameStartTimestamp: 1,
    gameDuration: 1800,
    gameVersion: '16.23.712.3456',
    teams: [{ teamId: 100, win: true, objectives: { champion: { kills: 20 }, tower: { kills: 8 } } }],
    participants: [
      {
        puuid: 'me',
        riotIdGameName: 'Hato',
        riotIdTagline: 'TUPP',
        teamId: 100,
        championId: 103,
        kills: 5,
        deaths: 2,
        assists: 5,
        totalMinionsKilled: 200,
        neutralMinionsKilled: 10,
        win: true,
        item0: 3089,
        perks: { styles: [{ description: 'primaryStyle', style: 8100, selections: [{ perk: 8112 }] }], statPerks: {} },
      },
      { puuid: 'mate', teamId: 100, championId: 1, kills: 15, win: true },
    ],
  },
};

test('compact match and owner row', () => {
  const m = compactLolMatch(MATCH);
  assert.equal(m.version, '16.23');
  assert.equal(m.players[0].cs, 210);
  assert.equal(m.players[0].runes.perks[0], 8112);
  assert.equal(compactLolMatch({}), null);
  const row = ownerRow(m, 'me');
  assert.equal(row.tk, 20);
  assert.equal(row.w, 1);
  assert.equal(ownerRow(m, 'nobody'), null);
  assert.ok(JSON.stringify(row).length < 2048, 'fits in R2 custom metadata');
});

// ---------- Endpoints (fetch and caches mocked) ----------

function memoryCache() {
  const map = new Map();
  return {
    match: async (k) => (map.has(k) ? new Response(map.get(k)) : undefined),
    put: async (k, r) => map.set(k, await r.text()),
    delete: async (k) => map.delete(k),
  };
}

async function call(path, env, ctx = { waitUntil: () => {} }) {
  const url = new URL(`https://www.teamupp.eu${path}`);
  return handleLol(new Request(url), env, ctx, url.pathname.split('/').pop());
}

test('profile: validation, not found, « Update » at most every 2 minutes', async () => {
  globalThis.caches = { default: memoryCache() };
  const env = { RIOT_API_KEY: KEY };
  const original = globalThis.fetch;
  try {
    assert.equal((await call('/api/lol/profile?region=xx&id=Hato-TUPP', env)).status, 400);
    assert.equal((await call('/api/lol/profile?region=euw&id=Ha-T', env)).status, 400);

    globalThis.fetch = async () => new Response('{}', { status: 404 });
    const missing = await call('/api/lol/profile?region=euw&id=Nobody-EUW', env);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, 'not-found');

    const puuid = 'p'.repeat(78);
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/riot/account/')) return Response.json({ puuid, gameName: 'Hato', tagLine: 'TUPP' });
      if (u.includes('/summoner/')) return Response.json({ summonerLevel: 300, profileIconId: 7 });
      if (u.includes('/league/')) return Response.json([{ queueType: 'RANKED_SOLO_5x5', tier: 'DIAMOND', rank: 'II', leaguePoints: 64, wins: 10, losses: 8 }]);
      if (u.includes('/spectator/')) return new Response('{}', { status: 404 });
      return new Response('{}', { status: 500 });
    };
    const ok = await call('/api/lol/profile?region=euw&id=hato-tupp', env);
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.account.gameName, 'Hato');
    assert.equal(body.ranked.solo.tier, 'DIAMOND');
    assert.equal(body.live, null);
    assert.ok(!JSON.stringify(body).includes(KEY));
    assert.equal(ok.headers.get('X-Robots-Tag'), 'noindex');

    const first = await call('/api/lol/profile?region=euw&id=Hato-TUPP&refresh=1', env);
    assert.equal(first.status, 200);
    const second = await call('/api/lol/profile?region=euw&id=Hato-TUPP&refresh=1', env);
    assert.equal(second.status, 429);
    const err = await second.json();
    assert.equal(err.error, 'too-soon');
    assert.ok(err.retryAfter > 100 && err.retryAfter <= 120);
  } finally {
    globalThis.fetch = original;
    delete globalThis.caches;
  }
});

test('matches: Riot busy → the missing ids and Retry-After (« update in progress »)', async () => {
  const original = globalThis.fetch;
  const stored = new Map();
  const env = {
    RIOT_API_KEY: KEY,
    PROFILES: {
      get: async (k) => (stored.has(k) ? { json: async () => JSON.parse(stored.get(k)) } : null),
      put: async (k, v) => stored.set(k, v),
    },
  };
  try {
    let n = 0;
    globalThis.fetch = async () => (n++ === 0 ? Response.json(MATCH) : new Response('{}', { status: 429, headers: { 'Retry-After': '20' } }));
    const res = await call(`/api/lol/matches?region=euw&puuid=${'p'.repeat(78)}&ids=EUW1_7000000001,EUW1_7000000002`, env);
    const body = await res.json();
    assert.equal(body.matches.length, 1);
    assert.deepEqual(body.missing, ['EUW1_7000000002']);
    assert.equal(body.retryAfter, 20);
    assert.ok(stored.has('lol/m/EUW1_7000000001.json'), 'match cached permanently');
    // Second call: from R2, no Riot call.
    globalThis.fetch = async () => assert.fail('no Riot call expected');
    const again = await (await call(`/api/lol/matches?region=euw&puuid=${'p'.repeat(78)}&ids=EUW1_7000000001`, env)).json();
    assert.equal(again.matches.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('suggest: a name without tag is checked with the region default tag, misses cached', async () => {
  globalThis.caches = { default: memoryCache() };
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return String(url).includes('/by-riot-id/Hato/EUW') ? Response.json({ puuid: 'p'.repeat(78), gameName: 'Hato', tagLine: 'EUW' }) : new Response('{}', { status: 404 });
  };
  try {
    const env = { RIOT_API_KEY: KEY };
    const found = await (await call('/api/lol/suggest?region=euw&q=Hato', env)).json();
    assert.deepEqual(found.players, [{ gameName: 'Hato', tagLine: 'EUW' }]);
    const none = await (await call('/api/lol/suggest?region=euw&q=Nobody', env)).json();
    assert.deepEqual(none.players, []);
    const before = calls.length;
    await call('/api/lol/suggest?region=euw&q=Nobody', env);
    assert.equal(calls.length, before, 'miss served from the cache');
    assert.deepEqual((await (await call('/api/lol/suggest?region=euw&q=ab', env)).json()).players, [], 'under 3 characters: no call');
    assert.ok(calls.every((u) => u.includes('/riot/account/v1/accounts/by-riot-id/')));
  } finally {
    globalThis.fetch = original;
    delete globalThis.caches;
  }
});
