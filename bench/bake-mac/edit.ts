// Compare sparse desktop bake with another checkout using the same macOS capture helper and encoder.
// MOGA_CAPTURE_VIEWS=1 node bench/bake-mac/edit.ts /path/to/checkout
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = path.resolve(process.argv[2] ?? '.');
const moduleAt = (file: string) => pathToFileURL(path.join(repo, file)).href;
const { createContext } = await import(moduleAt('ops/context.ts'));
const { registry } = await import(moduleAt('ops/registry.ts'));
const { stopCapture } = await import(moduleAt('ops/capture-mac.ts'));
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-depth-bake-'));
process.env.MOGA_HOME = path.join(project, 'home');
const composition = 'film';
const film = JSON.parse(fs.readFileSync(path.join(repo, 'examples/depth/compositions/depth.json'), 'utf8'));
film.meta.background = '#102030';
film.elements.push({ id: 'flash', type: 'shape', fixed: true, start: '45f', end: '46f', props: { x: 270, y: 288, w: 144, h: 144, fill: '#ff0000' } });
fs.mkdirSync(path.join(project, 'compositions'));
fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Depth bake benchmark' }));
fs.writeFileSync(path.join(project, 'compositions/film.json'), JSON.stringify(film));
const ctx = createContext(project);
try {
  const bake = () => registry.run('bake', { composition, views: 1, keys: true, seconds: [0, 1, 2], scale: 0.5 }, ctx);
  const cold = await bake();
  assert.equal(cold.baked, 3);
  await registry.run('set_props', { composition, element: 'flash', props: { x: 630 } }, ctx);
  const edit = await bake();
  assert.equal(edit.baked, 1);
  assert.equal(edit.kept, 2);
  const file = path.join(ctx.outDir, 'baked', edit.keys[1] + '.mp4');
  const frames = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'framemd5', '-'], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line && !line.startsWith('#'));
  assert.equal(frames.length, 30);
  const hash = createHash('sha256').update(frames.join('\n')).digest('hex');
  console.log(JSON.stringify({ coldMs: cold.ms, editMs: edit.ms, draws: edit.drawn, reused: edit.reused, encodes: edit.encodes, hash }));
} finally {
  stopCapture();
  await ctx.renderer.close();
  fs.rmSync(project, { recursive: true, force: true });
}
