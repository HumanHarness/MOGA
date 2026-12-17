// Values kept from files (ops/memo.ts): a computation that writes one of its own files, as reading a project brings
// an old file up to date, keeps one value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memo-home-'));
const { fileMemo } = await import('../ops/memo.ts');
const { closeProject } = await import('../ops/projects.ts');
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

test('closing a project lets go what was read from its files, and keeps what another project read', () => {
  const [a, b] = [0, 1].map(() => fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memo-')));
  for (const d of [a, b]) fs.writeFileSync(path.join(d, 'doc.json'), '{}');
  const memo = fileMemo<object>();
  let runs = 0;
  const read = (d: string) => memo(d, [path.join(d, 'doc.json')], () => (runs++, {}));
  read(a);
  read(b);
  closeProject('a', a);
  read(a);
  read(b);
  // a read again, b reused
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

test('a same-size edit within one filesystem tick reaches the memo and live sync even after the tick ends', async (t) => {
  const { FileStamps } = await import('../ops/live-stamps.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tick-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, 'one');
  const stat = fs.statSync(file, { bigint: true });
  const original = fs.statSync;
  t.mock.method(fs, 'statSync', (f: string, options: { bigint?: boolean }) => (f === file && options?.bigint ? stat : original(f, options)));
  const clock = t.mock.method(Date, 'now', () => Number(stat.ctimeMs));
  const stamps = new FileStamps(() => [dir, ['doc.json']]);
  stamps.start(() => {});
  t.after(() => stamps.stop());
  const memo = fileMemo<string>();
  const read = () => memo(file, [file], () => fs.readFileSync(file, 'utf8'));
  assert.equal(read(), 'one');
  fs.writeFileSync(file, 'two');
  clock.mock.mockImplementation(() => Number(stat.ctimeMs) + 2000);
  assert.equal(read(), 'two');
  assert.deepEqual(
    stamps.changed(() => false),
    ['doc.json'],
  );
  assert.deepEqual(
    stamps.changed(() => false),
    [],
  );
});
