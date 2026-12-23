// MOGA's CLI as the desktop app carries it (scripts/bundle.ts): what a process that stays up holds of its own code. V8
// keeps each loaded module's source, at two bytes a character once one of them is past Latin-1 (#2526).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { asciiSource, bundlePrograms } from '../scripts/bundle.ts';
import { BUNDLE } from '../scripts/engine-build.ts';
import { tmpProject } from './helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the bundled CLI is ASCII, reads what it rarely uses only then, and runs', async (t) => {
  const pkg = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  const dir = tmpProject('launch');
  t.after(() => {
    fs.rmSync(pkg, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // the package's layout, read from the checkout through links, with none of its sources
  for (const f of ['runtime', 'core', 'tokens', 'styles', 'skills', 'node_modules']) fs.symlinkSync(path.join(ROOT, f), path.join(pkg, f), 'junction');
  for (const f of ['moga_format.wasm', 'full/moga_format.wasm']) fs.cpSync(path.join(ROOT, 'engine/format/dist', f), path.join(pkg, 'engine/format/dist', f));
  const dist = path.join(pkg, 'dist');
  const [made] = await bundlePrograms(dist, BUNDLE, ['moga']);

  for (const f of fs.readdirSync(dist).filter((n) => n.endsWith('.js')))
    assert.ok(!/[^\0-\x7f]/.test(fs.readFileSync(path.join(dist, f), 'utf8')), `${f} is ASCII`);

  // what a start reads: the program and, on from there, every file imported outright
  const files = new Map(Object.entries(made!.outputs).map(([f, o]) => [path.basename(f), o]));
  const start = new Set<string>();
  const follow = (f: string) => {
    const o = files.get(f);
    if (!o || start.has(f)) return;
    start.add(f);
    for (const i of o.imports) if (i.kind === 'import-statement') follow(path.basename(i.path));
  };
  follow('moga.js');
  const inputs = [...start].flatMap((f) => Object.keys(files.get(f)!.inputs));
  for (const rare of [/node_modules\/unpdf\//, /moga_format_bytes/, /quickjs-singlefile/])
    assert.deepEqual(
      inputs.filter((i) => rare.test(i)),
      [],
      `${rare} is not read at start`,
    );

  // it runs from there, reading and compiling TSX with the Wasm beside it
  fs.writeFileSync(
    path.join(dir, 'compositions', 'one.tsx'),
    'export default (<Composition id="one" width={1280} height={720} fps={30} duration={1}><Rect id="card" w={60} h={60}/></Composition>);',
  );
  for (const args of [
    ['read-tsx', 'compositions/one.tsx'],
    ['timeline', 'one'],
  ]) {
    const r = spawnSync(process.execPath, [path.join(dist, 'moga.js'), ...args, '--project', dir, '--json'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /"card"/, `${args[0]} answers from the bundle`);
  }
});

test('a regular expression matches the same once it is ASCII, and other text past ASCII is refused', () => {
  const code = 'export const tone = (s) => s.replace(/(ā|á|ǎ|à)/g, "a").replace(/[\u4e00-\u9fff]+/u, "han").replace(/😀/u, "smile");';
  const out = asciiSource(code, 'a.js');
  assert.ok(!/[^\0-\x7f]/.test(out));
  const run = (c: string) => new Function(`${c.replace('export const tone =', 'return')}`)() as (s: string) => string;
  assert.equal(run(out)('kǎ卡片😀'), run(code)('kǎ卡片😀'));
  assert.throws(() => asciiSource('export const a = String.raw`é`;', 'a.js'), /not ASCII/);
});
