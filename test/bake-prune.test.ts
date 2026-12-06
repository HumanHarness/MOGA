// out/baked/ keeps within its budget (ops/registry/bake.ts): the segments least recently baked or asked for go first,
// and never one the bake just made or was asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prune } from '../ops/registry/bake.ts';

test('a full bake folder drops its oldest segments, never the ones just asked for', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-prune-'));
  ['a', 'b', 'c', 'd'].forEach((n, i) => {
    const f = path.join(dir, `${n}.mp4`);
    fs.writeFileSync(f, Buffer.alloc(100));
    fs.utimesSync(f, new Date(1e12 + i * 1000), new Date(1e12 + i * 1000));
  });
  fs.writeFileSync(path.join(dir, 'index.json'), '{}');
  prune(dir, new Set(['a.mp4']), 250);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['a.mp4', 'd.mp4', 'index.json']);
  fs.rmSync(dir, { recursive: true });
});
