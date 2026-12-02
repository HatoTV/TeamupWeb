import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FileStateStore } from '../../lol-stats/src/state/store.ts';
import { resolvePatches } from '../src/publish.ts';

const ddragon = (...versions: string[]) => ({ versions: async () => versions });

test('patches: current + previous of the same set; a new set drops the previous patch and its games', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tft-patches-'));
  try {
    const store = new FileStateStore(dir);
    // Set 18, patch 16.23 (Data Dragon gives the previous one).
    let state = await resolvePatches(store, 18, 1000, ddragon('16.23.1', '16.22.1', '16.21.1'));
    assert.equal(state.current, '16.23');
    assert.equal(state.previous, '16.22');
    await store.put('16.22/games/a.jsonl.gz', Buffer.from('x'));
    await store.put('16.23/games/b.jsonl.gz', Buffer.from('x'));
    await store.put('16.21/games/old.jsonl.gz', Buffer.from('x'));

    // New patch, same set: 16.24 + 16.23; 16.22 and older leave the state.
    state = await resolvePatches(store, 18, 2000, ddragon('16.24.1', '16.23.1', '16.22.1'));
    assert.deepEqual([state.current, state.previous], ['16.24', '16.23']);
    assert.deepEqual(await store.list('16.22/'), []);
    assert.deepEqual(await store.list('16.21/'), []);
    assert.equal((await store.list('16.23/')).length, 1);
    assert.deepEqual(Object.keys(state.firstSeen).sort(), ['16.23', '16.24']);

    // Set 19 on patch 17.1: the previous patch is Set 18 → dropped, games of Set 18 deleted.
    state = await resolvePatches(store, 19, 3000, ddragon('17.1.1', '16.24.1'));
    assert.deepEqual([state.current, state.previous, state.set], ['17.1', null, 19]);
    assert.deepEqual(await store.list('16.23/'), []);
    assert.deepEqual(Object.keys(state.firstSeen), ['17.1']);

    // Next patch of Set 19: current + previous again.
    state = await resolvePatches(store, 19, 4000, ddragon('17.2.1', '17.1.1'));
    assert.deepEqual([state.current, state.previous], ['17.2', '17.1']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
