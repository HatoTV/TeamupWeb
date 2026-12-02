#!/usr/bin/env node
// Records 2 real ranked solo games for the formula tests of the Progression tab (worker/test/progression.test.mjs),
// through a deployed TeamUpp Worker (a PR preview or production, compact match format 2): no Riot key on this machine.
// Anonymised: fake match ids, puuids and Riot IDs; the timeline keeps frames 10 and 15 and the CHAMPION_KILL events.
// Usage: node tools/profiles/progression-fixtures.mjs https://pr-47-teamupp.hatovod.workers.dev euw Pseudo-TAG
import { mkdirSync, writeFileSync } from 'node:fs';

const [base, region, slug] = process.argv.slice(2);
if (!base || !region || !slug) throw new Error('usage: progression-fixtures.mjs <site> <region> <Pseudo-TAG>');
const get = async (path) => {
  const res = await fetch(`${base}/api/lol/${path}`);
  if (!res.ok) throw new Error(`${res.status} on ${path.split('?')[0]}`);
  return res.json();
};

const profile = await get(`profile?region=${region}&id=${encodeURIComponent(slug)}`);
const puuid = profile.account.puuid;
const { ids } = await get(`match-ids?region=${region}&puuid=${puuid}&queue=solo&start=0`);
const out = [];
for (const id of ids) {
  if (out.length === 2) break;
  const { matches } = await get(`matches?region=${region}&puuid=${puuid}&ids=${id}`);
  const match = matches[0];
  if (!match || match.cv !== 2 || match.remake || match.duration < 20 * 60) continue;
  const timeline = await get(`timeline?region=${region}&id=${id}`);
  const n = out.length + 1;
  const fake = (i) => `FIXTURE_P${n}_${String(i + 1).padStart(2, '0')}`.padEnd(78, 'x');
  const owner = match.players.findIndex((p) => p.puuid === puuid);
  match.id = `EUW1_900000000${n}`;
  match.players = match.players.map((p, i) => ({ ...p, puuid: fake(i), name: `Player${i + 1}`, tag: 'TEST' }));
  const frames = timeline.info.frames.map((f, i) => ({
    timestamp: f.timestamp,
    ...(i === 10 || i === 15
      ? {
          participantFrames: Object.fromEntries(
            Object.entries(f.participantFrames).map(([k, pf]) => [k, { participantId: pf.participantId, totalGold: pf.totalGold, minionsKilled: pf.minionsKilled, jungleMinionsKilled: pf.jungleMinionsKilled, xp: pf.xp }])
          ),
        }
      : {}),
    events: f.events
      .filter((e) => e.type === 'CHAMPION_KILL')
      .map((e) => ({ type: e.type, timestamp: e.timestamp, killerId: e.killerId, victimId: e.victimId, assistingParticipantIds: e.assistingParticipantIds, position: e.position })),
  }));
  out.push({ owner, match, timeline: { metadata: { matchId: match.id }, info: { frames } } });
}
mkdirSync(new URL('../../worker/test/fixtures/', import.meta.url), { recursive: true });
out.forEach((g, i) => writeFileSync(new URL(`../../worker/test/fixtures/progression-${i + 1}.json`, import.meta.url), JSON.stringify(g)));
console.log(`recorded ${out.length} games (owner index ${out.map((g) => g.owner).join(', ')})`);
