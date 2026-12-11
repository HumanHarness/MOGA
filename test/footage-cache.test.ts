// The stills' disk budget (ops/footage-cache.ts): 10 % of the disk, 4–64 GiB; over it, the clips used longest ago go
// whole, never one in use, and down to 90 % so the next stretch does not sweep again; a clip that went is made again.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addedToClip, footageBudget, forgetFootage, IN_USE_MS, onClipGone, sweep, usedClip } from '../ops/footage-cache.ts';

const MB = 1024 ** 2;
beforeEach(() => forgetFootage());

/** An out/footage folder with clip folders of the sizes given (MB), each last used `ago` ms before `now`. */
function footage(clips: Record<string, { mb: number; ago: number }>, now: number) {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-footage-')), 'out', 'footage');
  for (const [name, c] of Object.entries(clips)) {
    const d = path.join(root, name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '000001.jpg'), Buffer.alloc(c.mb * MB));
    const t = (now - c.ago) / 1000;
    fs.utimesSync(d, t, t);
  }
  return root;
}

test('the budget is a tenth of the disk, between 4 and 64 GiB; MOGA_FOOTAGE_CACHE_MB sets it', () => {
  const b = footageBudget(os.tmpdir());
  assert.ok(b >= 4 * 1024 ** 3 && b <= 64 * 1024 ** 3, String(b));
  assert.equal(b % (256 * MB), 0);
  process.env.MOGA_FOOTAGE_CACHE_MB = '100';
  try {
    assert.equal(footageBudget(os.tmpdir()), 100 * MB);
  } finally {
    delete process.env.MOGA_FOOTAGE_CACHE_MB;
  }
});

test('within the budget nothing goes', () => {
  const now = Date.now();
  const root = footage({ 'a@30': { mb: 2, ago: 3_600_000 }, 'b@30': { mb: 2, ago: 7_200_000 } }, now);
  assert.deepEqual(sweep(root, now, 10 * MB), []);
  assert.equal(fs.readdirSync(root).length, 2);
});

test('over it, the clips used longest ago go whole, down to 90 %, and the code that made them hears it', () => {
  const now = Date.now();
  const root = footage({ 'old@30': { mb: 4, ago: 3 * 3_600_000 }, 'older@30': { mb: 4, ago: 5 * 3_600_000 }, 'recent@30': { mb: 4, ago: 3_600_000 } }, now);
  const heard: string[] = [];
  onClipGone((d) => heard.push(path.basename(d)));
  // 12 MB in a 10 MB budget: down to 9, so the oldest (4) is enough, then 8 left
  assert.deepEqual(
    sweep(root, now, 10 * MB).map((d) => path.basename(d)),
    ['older@30'],
  );
  assert.deepEqual(heard, ['older@30']);
  assert.deepEqual(fs.readdirSync(root).sort(), ['old@30', 'recent@30']);
  onClipGone(() => {});
});

test('a clip in use is never swept, even past the budget', () => {
  const now = Date.now();
  const root = footage({ 'playing@30': { mb: 6, ago: 10_000 }, 'idle@30': { mb: 6, ago: IN_USE_MS + 1 } }, now);
  assert.deepEqual(
    sweep(root, now, 4 * MB).map((d) => path.basename(d)),
    ['idle@30'],
  );
  // what stays in use stays, though it is still over
  assert.deepEqual(sweep(root, now, 4 * MB), []);
  assert.deepEqual(fs.readdirSync(root), ['playing@30']);
});

test('asking for a clip keeps it; adding stills sweeps the others', () => {
  const now = Date.now();
  const root = footage({ 'a@30': { mb: 3, ago: 2 * 3_600_000 }, 'b@30': { mb: 3, ago: 3 * 3_600_000 } }, now);
  // b was asked for now: a is the one used longest ago
  usedClip(path.join(root, 'b@30'), now);
  process.env.MOGA_FOOTAGE_CACHE_MB = '8';
  try {
    const c = path.join(root, 'c@30');
    fs.mkdirSync(c);
    fs.writeFileSync(path.join(c, '000001.jpg'), Buffer.alloc(3 * MB));
    assert.deepEqual(
      addedToClip(c, 3 * MB, now).map((d) => path.basename(d)),
      ['a@30'],
    );
  } finally {
    delete process.env.MOGA_FOOTAGE_CACHE_MB;
  }
  assert.deepEqual(fs.readdirSync(root).sort(), ['b@30', 'c@30']);
});
