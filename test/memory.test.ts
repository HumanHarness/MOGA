// The memory MOGA's drawing may take (ops/memory.ts): a person's cap, else half the machine's, and how many pages that allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memory-'));
const { memoryCap, memoryState, pagesFor, setMemoryCap } = await import('../ops/memory.ts');

test('a page for each GiB past MOGA’s own, at least one, at most what is wanted', () => {
  assert.equal(pagesFor(2, 1), 1);
  assert.equal(pagesFor(2, 2), 1);
  assert.equal(pagesFor(2, 4), 2);
  assert.equal(pagesFor(3, 4), 3);
  assert.equal(pagesFor(4, 16), 4);
});

test('the cap is kept in the MOGA home beside the other settings, and 0 hands it back to MOGA', () => {
  const file = path.join(process.env.MOGA_HOME!, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ folders: ['/x'] }));
  assert.equal(memoryCap(), 0);
  setMemoryCap(2);
  assert.equal(memoryCap(), 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { folders: ['/x'], memory: 2 });
  const s = memoryState();
  assert.equal(s.budget, 2);
  assert.equal(s.render_workers, 1);
  assert.equal(s.web_bake_stages, 1);
  setMemoryCap(0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { folders: ['/x'] });
  assert.equal(memoryState().budget, Math.round((os.totalmem() / 2 ** 31) * 10) / 10);
});
