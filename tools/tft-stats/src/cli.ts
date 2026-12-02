// Usage: node src/cli.ts <command> [--source=riot|fixtures]   (see README.md)
//   crawl | publish | full        collection and statistics (Riot source: only when TFT_RIOT_API_ENABLED=true)
//   pipeline --source=fixtures    fixtures → crawl → comps → statistics → tools/tft-fixtures-site/ (pages, TFT profile)
//   record                        real fixtures with RIOT_DEV_KEY (pseudonymised), synthetic otherwise
//   coverage                      games collected by rank and queue, comps above the threshold
//   smoke | count                 key check, players per tier (Riot source)
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { RiotClient } from '../../lol-stats/src/riot/client.ts';
import type { Platform } from '../../lol-stats/src/riot/routing.ts';
import { r2FromEnv, r2PublicFromEnv } from '../../lol-stats/src/state/r2.ts';
import { FileStateStore, getJson, type StateStore } from '../../lol-stats/src/state/store.ts';
import type { TftStatic, TftStatsFile } from '../../../src/app/tft/logic/tft-types.ts';
import { readFlags } from '../../flags.mjs';
import { REPO_DIR, TIERS, loadConfig } from './config.ts';
import { PATCHES_KEY, crawlPlatform, loadPlayers, type PatchState } from './crawl.ts';
import { recordFixtures, devKey } from './fixtures/record.ts';
import { writeSyntheticFixtures } from './fixtures/synthetic.ts';
import { STATS_DIR, publish, resolvePatches, storedRecords } from './publish.ts';
import { FIXTURES_DIR, FixtureTftSource, RiotTftSource, type TftDataSource } from './source/source.ts';
import { loadSetData } from './static.ts';

const command = process.argv[2] ?? 'full';
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const flags = readFlags({ ...process.env, ...(arg('source') ? { TFT_DATA_SOURCE: arg('source') } : {}) });
const useFixtures = flags.source === 'fixtures';
/** Fixture runs: lower comp threshold (a few hundred games), everything in its own folders. */
const config = loadConfig(
  useFixtures
    ? {
        minCompGames: Number(process.env['TFT_STATS_MIN_COMP_GAMES'] ?? 40),
        minItemGames: 30,
        minHolderGames: 15,
        minTrioGames: 10,
        minVariantGames: 10,
        shrinkGames: 20,
        stateDir: join(REPO_DIR, 'tools/tft-stats/.state-fixtures'),
      }
    : {}
);
/** Test data for the site, outside public/: copied into the build only for previews (tools/cloudflare-assets.mjs). */
const FIXTURE_OUT = join(REPO_DIR, 'tools/tft-fixtures-site');

/** The Riot source exists only when the TFT API is enabled: otherwise the command ends without any call. */
function riotSourceOrExit(): TftDataSource {
  if (!flags.tftRiotApi) {
    console.log('TFT_RIOT_API_ENABLED is not true: no TFT API call (nothing to do).');
    process.exit(0);
  }
  return new RiotTftSource(new RiotClient({ apiKey: config.apiKey }));
}

/** Private state: R2 (prefix `tft-stats/`) on GitHub Actions, a local folder otherwise (always local for fixtures). */
function openStore(): StateStore {
  if (useFixtures) return new FileStateStore(config.stateDir);
  return r2FromEnv({ ...process.env, R2_PREFIX: 'tft-stats' }) ?? new FileStateStore(config.stateDir);
}

/** Patches: Data Dragon for Riot data, the fixtures' own for fixtures. */
async function patchesFor(store: StateStore, source: TftDataSource): Promise<PatchState> {
  if (source instanceof FixtureTftSource) {
    const meta = source.meta()!;
    const now = Date.now();
    return { current: meta.patch, previous: meta.previousPatch, firstSeen: { [meta.patch]: now - 10 * 86_400_000, ...(meta.previousPatch ? { [meta.previousPatch]: now - 24 * 86_400_000 } : {}) } };
  }
  return resolvePatches(store, config.set);
}

async function crawl(source: TftDataSource, budgetMinutes = config.budgetMinutes) {
  const store = openStore();
  const patches = await patchesFor(store, source);
  const deadline = Date.now() + budgetMinutes * 60_000;
  const platforms = source instanceof FixtureTftSource ? (source.meta()!.platforms as Platform[]) : config.platforms;
  console.log(`Crawl (${source.kind}) ${platforms.join(', ')} · patches ${patches.current}${patches.previous ? ` and ${patches.previous}` : ''}`);
  const reports = await Promise.all(platforms.map((platform) => crawlPlatform(platform, patches, config, { source, store }, deadline)));
  for (const r of reports) console.log(JSON.stringify(r));
  return { store, patches };
}

async function publishAll(store: StateStore, patches: PatchState, source: TftDataSource) {
  const list = [patches.current, ...(patches.previous ? [patches.previous] : [])];
  const fixtures = source instanceof FixtureTftSource;
  const publicStore = fixtures ? null : r2PublicFromEnv();
  await publish(
    list.map((patch) => ({ patch, releasedAt: patches.firstSeen[patch], records: () => storedRecords(store, patch) })),
    loadSetData(config.set),
    config,
    { publicStore, writeAllLocally: fixtures || !publicStore },
    { outDir: fixtures ? join(FIXTURE_OUT, 'stats') : STATS_DIR, ...(fixtures ? { source: 'fixtures', synthetic: !!source.meta()?.synthetic } : {}) }
  );
}

/** Fixtures present, else recorded (RIOT_DEV_KEY) or synthetic ones. */
async function ensureFixtures(): Promise<FixtureTftSource> {
  const source = new FixtureTftSource();
  // Recorded games are kept; synthetic ones are cheap and regenerated (always in step with the generator).
  if (source.meta()?.recorded) return source;
  if (devKey()) {
    try {
      await recordFixtures();
      return new FixtureTftSource();
    } catch (e) {
      console.warn(`Recording failed (${e instanceof Error ? e.message : 'error'}): synthetic fixtures.`);
    }
  }
  generateSynthetic();
  return new FixtureTftSource();
}

function generateSynthetic() {
  const current = JSON.parse(readFileSync(`${REPO_DIR}public/data/tft/static/current.json`, 'utf8')) as { set: number; version: string };
  const data = JSON.parse(readFileSync(`${REPO_DIR}public/data/tft/static/set${current.set}/en.json`, 'utf8')) as TftStatic;
  const augments = (JSON.parse(readFileSync(`${REPO_DIR}public/data/tft/static/set${current.set}/augments-en.json`, 'utf8')) as Array<{ id: string }>).map((a) => a.id);
  const [major, minor] = current.version.split('.').map(Number);
  const meta = writeSyntheticFixtures({
    data,
    augments,
    patch: `${major}.${minor}`,
    previousPatch: minor ? `${major}.${minor! - 1}` : null,
    matches: Number(process.env['TFT_FIXTURE_MATCHES'] ?? 600),
    dir: FIXTURES_DIR,
  });
  console.log(`Synthetic fixtures: ${meta.matches} games (set ${meta.set}, patch ${meta.patch}) in ${FIXTURES_DIR}`);
}

/** fixtures → crawl → comps and statistics → JSON read by the pages; Riot-shaped files copied for the TFT profile. */
async function pipeline() {
  if (!useFixtures) throw new Error('pipeline runs on fixtures: npm run tft:pipeline -- --source=fixtures');
  const source = await ensureFixtures();
  rmSync(config.stateDir, { recursive: true, force: true });
  rmSync(FIXTURE_OUT, { recursive: true, force: true });
  const { store, patches } = await crawl(source, 30);
  await publishAll(store, patches, source);
  // The Worker's fixture source reads these (TFT profile on previews).
  mkdirSync(join(FIXTURE_OUT, 'riot'), { recursive: true });
  cpSync(FIXTURES_DIR, join(FIXTURE_OUT, 'riot'), { recursive: true });
  console.log(`Fixture data ready in ${FIXTURE_OUT} (never in a production build).`);
}

/** Games by rank and queue, comps above the threshold: when to switch TFT_STATS_PUBLIC on. */
async function coverage() {
  const store = openStore();
  const state = await getJson<PatchState>(store, PATCHES_KEY);
  if (!state) {
    console.log('No collected game yet.');
    return;
  }
  const counts: Record<string, number> = {};
  const matches = new Set<string>();
  for await (const r of storedRecords(store, state.current)) {
    if (r.pl !== 1) continue; // one board per game
    matches.add(r.m);
    counts[`${r.q} ${r.t}`] = (counts[`${r.q} ${r.t}`] ?? 0) + 1;
  }
  console.log(`Patch ${state.current}: ${matches.size} games`);
  for (const q of config.queues) for (const t of TIERS) console.log(`  ${q.padEnd(9)} ${t.padEnd(11)} ${counts[`${q} ${t}`] ?? 0}`);
  const dir = useFixtures ? join(FIXTURE_OUT, 'stats') : STATS_DIR;
  const file = join(dir, state.current, 'ranked', 'platinum_plus.json');
  const comps = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as TftStatsFile).comps.length : 0;
  console.log(`Comps above ${config.minCompGames} games (ranked, Platinum+): ${comps}`);
  console.log(comps >= 10 ? 'Coverage reached: TFT_STATS_PUBLIC can be switched on.' : 'Coverage not reached yet: keep TFT_STATS_PUBLIC=false.');
}

/** Checks that the key can call the TFT APIs (status and limits only, never the key). */
async function smoke() {
  if (!flags.tftRiotApi) {
    console.log('TFT_RIOT_API_ENABLED is not true: no TFT API call.');
    return;
  }
  const source = new RiotTftSource(new RiotClient({ apiKey: config.apiKey, maxRetries: 1 }));
  const platform = config.platforms[0]!;
  const challenger = await source.apexLeague(platform, 'CHALLENGER', 'ranked');
  console.log(`challenger: ${challenger?.entries.length ?? 0} players`);
  const puuid = challenger?.entries[0]?.puuid;
  if (puuid) {
    const ids = await source.matchIds(platform, puuid, Math.floor(Date.now() / 1000) - 7 * 86400, 5);
    const m = ids?.[0] ? await source.match(platform, ids[0]) : null;
    console.log(`match: set ${m?.info.tft_set_number ?? '—'}, queue ${m?.info.queue_id ?? '—'}; invalid responses: ${source.stats.invalid}`);
  }
}

/** Players per tier and per queue (sizing of the collection). */
async function count() {
  const source = riotSourceOrExit();
  for (const platform of config.platforms as Platform[]) {
    const list = await loadPlayers(source, new FileStateStore(`${config.stateDir}/count`), platform, config, Date.now());
    const byTier: Record<string, number> = {};
    for (const p of list.players) for (const [q, t] of Object.entries(p.tiers)) byTier[`${q} ${t}`] = (byTier[`${q} ${t}`] ?? 0) + 1;
    console.log(platform, list.players.length, 'players', JSON.stringify(byTier));
  }
}

const sourceFor = async (): Promise<TftDataSource> => (useFixtures ? ensureFixtures() : riotSourceOrExit());

const commands: Record<string, () => Promise<void>> = {
  crawl: async () => void (await crawl(await sourceFor())),
  publish: async () => {
    const source = await sourceFor();
    const store = openStore();
    await publishAll(store, await patchesFor(store, source), source);
  },
  full: async () => {
    const source = await sourceFor();
    const { store, patches } = await crawl(source);
    await publishAll(store, patches, source);
  },
  pipeline,
  record: async () => {
    if (devKey()) await recordFixtures();
    else generateSynthetic();
  },
  coverage,
  smoke,
  count,
};
const run = commands[command];
if (!run) {
  console.error(`Unknown command: ${command} (${Object.keys(commands).join(', ')})`);
  process.exit(1);
}
await run();
