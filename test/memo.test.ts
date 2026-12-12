// Values kept from files (ops/memo.ts): a computation that writes one of its own files, as reading a project brings
// an old file up to date, keeps one value, so a bake's capture finds the composition it compiled (ops/registry/bake.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memo-home-'));
const { fileMemo } = await import('../ops/memo.ts');
const { createContext } = await import('../ops/context.ts');

test('a computation that rewrites its own file is kept, and the next call reuses it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memo-'));
  const f = path.join(dir, 'doc.json');
  fs.writeFileSync(f, '{"x": 0.0}');
  const memo = fileMemo<{ x: number }>();
  let runs = 0;
  const read = () => {
    runs++;
    const text = fs.readFileSync(f, 'utf8');
    const v = JSON.parse(text);
    const tidy = JSON.stringify(v);
    if (tidy !== text) fs.writeFileSync(f, tidy);
    return v;
  };
  const first = memo('doc', [f], read);
  assert.equal(memo('doc', [f], read), first);
  assert.equal(runs, 2);
  fs.writeFileSync(f, '{"x":1}');
  assert.equal(memo('doc', [f], read).x, 1);
  assert.equal(runs, 3);
});

test('a project opened fresh compiles one composition, so its first bake is not told it changed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memo-sample-'));
  const sample = path.resolve(import.meta.dirname, '..', 'examples', 'sample');
  fs.cpSync(sample, dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const ctx = createContext(dir);
  const c = ctx.project.compiled({ composition: 'moga-promo' });
  assert.equal(ctx.project.compiled({ composition: 'moga-promo' }), c);
});
