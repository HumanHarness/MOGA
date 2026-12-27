// MOGA's CLI as the desktop app carries it (scripts/bundle.ts): what a process that stays up holds of its own code. V8
// keeps each loaded module's source, at two bytes a character once one of them is past Latin-1 (#2526).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Project } from '../ops/project.ts';
import { idOf } from '../ops/projects.ts';
import { askServe } from '../ops/shared-serve.ts';
import { tsxNames } from '../ops/tsx-list.ts';
import { asciiSource, bundlePrograms, PROGRAMS } from '../scripts/bundle.ts';
import { endServe } from './serve-here.ts';
import { tmpProject } from './helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

const ascii = (dist: string) => {
  const files = fs.readdirSync(dist).filter((n) => n.endsWith('.js'));
  for (const f of files) assert.ok(!/[^\0-\x7f]/.test(fs.readFileSync(path.join(dist, f), 'utf8')), `${f} is ASCII`);
  return files;
};

test('the npm package bundles every program as ASCII', async (t) => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }));
  await bundlePrograms(dist, 'npm');
  const files = ascii(dist);
  for (const program of Object.keys(PROGRAMS)) assert.ok(files.includes(`${program}.js`), `${program}.js is made`);
});

test('the app bundles every program as ASCII; its CLI reads what it rarely uses only then, and runs', async (t) => {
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
  const [made] = await bundlePrograms(dist, 'app');

  ascii(dist);

  // what a file reads as it loads: itself and, on from there, every file imported outright
  const files = new Map(Object.entries(made!.outputs).map(([f, o]) => [path.basename(f), o]));
  const loads = (f: string, read = new Set<string>()) => {
    const o = files.get(f);
    if (!o || read.has(f)) return read;
    read.add(f);
    for (const i of o.imports) if (i.kind === 'import-statement') loads(path.basename(i.path), read);
    return read;
  };
  const size = (read: Set<string>) => [...read].reduce((n, f) => n + files.get(f)!.bytes, 0);
  // moga.js only chooses: every command but `moga mcp` and `serve --background` goes on in the file of cli/run.ts
  const start = loads([...files.keys()].find((f) => files.get(f)!.entryPoint === 'cli/run.ts')!);
  // the program that only finds or starts a serve leaves the rest of MOGA unread (#2788)
  assert.ok(size(loads('moga.js')) < size(start) / 10, `the starter reads ${size(loads('moga.js'))} of ${size(start)} bytes`);
  const inputs = [...start].flatMap((f) => Object.keys(files.get(f)!.inputs));
  assert.ok(inputs.includes('ops/registry.ts'), 'the operations are read at start');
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
  // with what V8 compiled kept in the MOGA home, of the last builds only
  const compiled = path.join(pkg, 'home', 'compiled');
  for (const n of ['a', 'b', 'c', 'd']) fs.mkdirSync(path.join(compiled, n), { recursive: true });
  const { NODE_COMPILE_CACHE: _tests, ...env } = process.env;
  for (const args of [
    ['read-tsx', 'compositions/one.tsx'],
    ['timeline', 'one'],
  ]) {
    const r = spawnSync(process.execPath, [path.join(dist, 'moga.js'), ...args, '--project', dir, '--json'], {
      encoding: 'utf8',
      env: { ...env, MOGA_HOME: path.join(pkg, 'home') },
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /"card"/, `${args[0]} answers from the bundle`);
  }
  const builds = fs.readdirSync(compiled);
  const ours = builds.filter((n) => n.length > 1);
  assert.equal(ours.length, 1, 'both ran from one build');
  assert.ok(fs.readdirSync(path.join(compiled, ours[0]!), { recursive: true }).length > 1, 'its code is kept');
  assert.ok(builds.length < 5, 'older builds go');
});

test(
  "the app's own engine draws, whichever program started the serve",
  { skip: process.platform === 'win32' && 'a script stands in for the engine' },
  async (t) => {
    // as the app unpacks it (scripts/engine-build.ts): moga/dist beside bin/
    const engine = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-engine-'));
    const pkg = path.join(engine, 'moga');
    const dir = tmpProject('launch');
    const ran = path.join(engine, 'ran');
    fs.mkdirSync(pkg);
    fs.mkdirSync(path.join(engine, 'bin'));
    for (const f of ['runtime', 'core', 'tokens', 'styles', 'skills', 'node_modules']) fs.symlinkSync(path.join(ROOT, f), path.join(pkg, f), 'junction');
    for (const f of ['moga_format.wasm', 'full/moga_format.wasm']) fs.cpSync(path.join(ROOT, 'engine/format/dist', f), path.join(pkg, 'engine/format/dist', f));
    await bundlePrograms(path.join(pkg, 'dist'), 'app');
    for (const tool of ['ffmpeg', 'moga-gpu'])
      fs.writeFileSync(path.join(engine, 'bin', tool), `#!/bin/sh\necho ${tool} >> '${ran}'\nexit 1\n`, { mode: 0o755 });

    // an agent is the first to need a serve, and the app then works in it
    const { MOGA_GPU: _, ...env } = process.env;
    const agent = spawn(process.execPath, [path.join(pkg, 'dist', 'moga.js'), 'mcp', '--project', dir], { env, stdio: ['pipe', 'pipe', 'inherit'] });
    t.after(() => {
      agent.kill();
      endServe();
      fs.rmSync(engine, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const hello = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } };
    agent.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: hello }) + '\n');
    await once(agent.stdout, 'data');
    const { url } = JSON.parse(fs.readFileSync(path.join(process.env.MOGA_HOME!, 'serve', 'serve.json'), 'utf8')) as { url: string };
    await askServe('POST', `${url}/p/${idOf(dir)}/api/ops/render`, { composition: tsxNames(new Project(dir))[0] }, 60_000);
    assert.match(fs.readFileSync(ran, 'utf8'), /moga-gpu/);
  },
);

test('a regular expression matches the same once it is ASCII, and other text past ASCII is refused', () => {
  const code =
    'export const tone = (s) => s.replace(/(ā|á|ǎ|à)/g, "a").replace(/[\u4e00-\u9fff]+/u, "han").replace(/😀/u, "smile").replace(/\\é\\\\ö/, "escaped");';
  const out = asciiSource(code, 'a.js');
  assert.ok(!/[^\0-\x7f]/.test(out));
  const run = (c: string) => new Function(`${c.replace('export const tone =', 'return')}`)() as (s: string) => string;
  assert.equal(run(out)('kǎ卡片😀é\\ö'), run(code)('kǎ卡片😀é\\ö'));
  assert.match(run(out)('é\\ö'), /escaped/);
  assert.throws(() => asciiSource('export const a = String.raw`é`;', 'a.js'), /not ASCII/);
});
