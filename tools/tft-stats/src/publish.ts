import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DataDragon } from '../../lol-stats/src/ddragon.ts';
import { currentPatch, previousPatch } from '../../lol-stats/src/patch.ts';
import { decodeJsonl, getJson, putJson, type StateStore } from '../../lol-stats/src/state/store.ts';
import type { TftStatsFile, TftStatsMeta } from '../../../src/app/tft/logic/tft-types.ts';
import { aggregateQueue } from './aggregate/aggregate.ts';
import { RANK_FILTERS, REPO_DIR, type Config } from './config.ts';
import { PATCHES_KEY, gamesPrefix, type PatchState } from './crawl.ts';
import type { BoardRecord } from './extract.ts';
import { metaSchema, statsFileSchema } from './schema.ts';
import type { SetData } from './static.ts';

export const STATS_DIR = join(REPO_DIR, 'public/data/tft/stats');
/** Files kept in Git (prerendering of the default view); the others are served from the public R2 bucket. */
export const GIT_FILTER = 'platinum_plus';

/**
 * Current patch (Data Dragon, same numbering as TFT) and the previous one, like the LoL statistics; a new patch is
 * recorded when first seen. A NEW SET starts from scratch: the previous patch belongs to the old set (other champions,
 * traits and items), so it is dropped and only the new set's patch is kept. The games of patches no longer kept are
 * deleted from the private state.
 */
export async function resolvePatches(store: StateStore, set: number, now = Date.now(), ddragon: Pick<DataDragon, 'versions'> = new DataDragon()): Promise<PatchState> {
  const versions = await ddragon.versions();
  const { patch } = currentPatch(versions);
  const saved = await getJson<PatchState>(store, PATCHES_KEY);
  const newSet = !!saved && (saved.set ?? 18) !== set;
  const sameSet = !newSet;
  const state: PatchState = saved && sameSet ? saved : { current: patch, previous: null, firstSeen: {}, set };
  if (sameSet && state.current !== patch) {
    state.previous = state.current;
    state.current = patch;
  }
  // Previous patch from Data Dragon only within the same set (never on the first patch of a new set).
  if (sameSet) state.previous ??= previousPatch(versions, patch);
  state.set = set;
  state.firstSeen[patch] ??= now;
  if (state.previous) state.firstSeen[state.previous] ??= now - 14 * 86_400_000;
  for (const p of Object.keys(state.firstSeen)) if (p !== state.current && p !== state.previous) delete state.firstSeen[p];
  await putJson(store, PATCHES_KEY, state);
  // Private state of the patches no longer kept (games, seen ids).
  const kept = new Set([state.current, ...(state.previous ? [state.previous] : [])]);
  for (const key of await store.list('')) {
    const p = /^(\d+\.\d+)\//.exec(key)?.[1];
    if (p && !kept.has(p)) await store.delete(key);
  }
  if (newSet) console.log(`New set ${set} (was ${saved.set ?? 18}): previous patch dropped, only ${patch} is kept.`);
  return state;
}

export async function* storedRecords(store: StateStore, patch: string): AsyncGenerator<BoardRecord> {
  for (const key of await store.list(gamesPrefix(patch))) {
    const body = await store.get(key);
    if (body) yield* decodeJsonl<BoardRecord>(body);
  }
}

export interface PublishTarget {
  /** Public bucket (all files) when configured. */
  publicStore: StateStore | null;
  /** Write every filter locally (development) instead of the Git subset only. */
  writeAllLocally: boolean;
}

const fileKey = (f: Pick<TftStatsFile, 'patch' | 'queue' | 'filter'>) => `${f.patch}/${f.queue}/${f.filter}.json`;

/** Aggregates each patch and queue, validates and writes the files and `meta.json`. */
export async function publish(
  patches: Array<{ patch: string; releasedAt?: number; records: () => AsyncIterable<BoardRecord> | Iterable<BoardRecord> }>,
  data: SetData,
  config: Config,
  target: PublishTarget,
  options: { now?: Date; outDir?: string; source?: 'fixtures'; synthetic?: boolean } = {}
): Promise<TftStatsMeta> {
  const generatedAt = (options.now ?? new Date()).toISOString();
  const outDir = options.outDir ?? STATS_DIR;
  const marks = options.source ? { source: options.source, synthetic: !!options.synthetic } : {};
  const meta: TftStatsMeta = { set: data.set, latest: patches[0]!.patch, patches: [], queues: config.queues, filters: [...RANK_FILTERS], ...marks };
  for (const { patch, releasedAt, records } of patches) {
    const all: BoardRecord[] = [];
    for await (const r of records()) all.push(r);
    const matches: Record<string, number> = {};
    for (const queue of config.queues) {
      for (const file of aggregateQueue(all, patch, queue, data, config, generatedAt)) {
        Object.assign(file, marks);
        const parsed = statsFileSchema.parse(file);
        matches[`${queue}|${file.filter}`] = file.matches;
        const body = JSON.stringify(parsed);
        if (target.publicStore) await target.publicStore.put(`tft/stats/${fileKey(file)}`, Buffer.from(body), { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' });
        if (target.writeAllLocally || file.filter === GIT_FILTER) {
          const out = join(outDir, fileKey(file));
          mkdirSync(dirname(out), { recursive: true });
          writeFileSync(out, body);
        }
        console.log(`${patch} ${queue} ${file.filter}: ${file.matches} matches, ${file.comps.length} comps, ${file.champions.length} champions, ${file.items.length} items`);
      }
    }
    meta.patches.push({ patch, updatedAt: generatedAt, ...(releasedAt ? { releasedAt: new Date(releasedAt).toISOString() } : {}), matches });
  }
  const parsedMeta = metaSchema.parse(meta);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'meta.json'), JSON.stringify(parsedMeta, null, 1) + '\n');
  if (target.publicStore) {
    await target.publicStore.put('tft/stats/meta.json', Buffer.from(JSON.stringify(parsedMeta)), { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' });
    // Patches no longer published (older patch, previous set) leave the public bucket too.
    for (const key of await target.publicStore.list('tft/stats/')) {
      const p = key.split('/')[2] ?? '';
      if (/^\d+\.\d+$/.test(p) && !patches.some((x) => x.patch === p)) await target.publicStore.delete(key);
    }
  }
  // Only the published patches stay on disk.
  const keep = new Set(patches.map((p) => p.patch));
  for (const dir of existsSync(outDir) ? readdirSync(outDir) : []) if (/^\d+\.\d+$/.test(dir) && !keep.has(dir)) rmSync(join(outDir, dir), { recursive: true, force: true });
  return parsedMeta;
}
