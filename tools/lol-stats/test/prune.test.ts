import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pruneStatePatches } from '../src/publish.ts';
import { FileStateStore } from '../src/state/store.ts';

test('state: only the current and previous patches are kept', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lol-prune-'));
  try {
    const store = new FileStateStore(dir);
    for (const key of ['16.23/games/a.jsonl.gz', '16.22/seen-EUW1.txt.gz', '16.21/games/b.jsonl.gz', '16.20/meta.json', 'published/16.21.json', 'published/16.23.json', 'players/EUW1.tsv.gz']) {
      await store.put(key, Buffer.from('x'));
    }
    const deleted = await pruneStatePatches(store, new Set(['16.23', '16.22']), ['16.23.1', '16.22.1', '16.21.1', '16.20.1', 'lolpatch_7.20']);
    assert.equal(deleted, 3);
    assert.deepEqual(await store.list(''), ['16.22/seen-EUW1.txt.gz', '16.23/games/a.jsonl.gz', 'players/EUW1.tsv.gz', 'published/16.23.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
