// Run from the repository root after building engine/pkg. A busy port must fail before launching the Studio.
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject, REPO } from '../test/helpers.ts';

const dir = tmpProject(),
  file = 'compositions/layers.tsx';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tool-test-'));
process.env.MOGA_HOME = home;
process.env.MOGA_FILE_MANAGER = 'off'; // opens no Finder or Explorer window (ops/reveal.ts)
const ctx = createContext(dir);
const original = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const read = () => fs.readFileSync(path.join(dir, file), 'utf8');
const inline = 'compositions/inline.tsx';
const source = fs
  .readFileSync(path.join(REPO, 'examples/camera-pad/inline.tsx'), 'utf8')
  .replace('duration={12}', 'duration={40}')
  .replace('</Composition>', '<Audio id="music" src="media/beat.wav" /></Composition>');
let heard = false;
const shot = 'compositions/shot.tsx';
const camera = fs.readFileSync(path.join(REPO, 'examples/camera-pad/shot.tsx'), 'utf8');
const handler = createHandler(ctx.project, { registry, ctx });
let writes = 0;
try {
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=0.35*sin(2*PI*220*t)*(1+sin(2*PI*2*t)):s=16000:d=40',
    path.join(dir, 'media', 'beat.wav'),
  ]);
  const parameters = 'compositions/linked.tsx';
  const example = (name: string) => fs.readFileSync(path.join(REPO, 'examples/camera-pad', name + '.tsx'), 'utf8');
  const desk = 'compositions/console.tsx';
  const inputs = 'compositions/inputs.tsx';
  fs.writeFileSync(path.join(dir, desk), example('console'));
  fs.writeFileSync(path.join(dir, inputs), example('inputs'));
  fs.writeFileSync(path.join(dir, parameters), example('linked'));
  fs.writeFileSync(path.join(dir, 'compositions/pulse.tsx'), example('pulse'));
  fs.writeFileSync(path.join(dir, inline), source);
  fs.writeFileSync(path.join(dir, file), original);
  fs.writeFileSync(path.join(dir, shot), camera);
  fs.mkdirSync(path.join(REPO, 'out/studio-nsh'), { recursive: true });
  await registry.run('put_tool_panel', { toolSource: 'function panel(){return <GesturePad version={1} title="Orbit" mapping="position" />}' }, ctx);
  const server = await listen((req, res) => {
    if (req.url?.endsWith('/media/beat.wav')) heard = true;
    if (req.url === '/api/ops/apply_tool_gesture' || req.url === '/api/ops/apply_tool_console') writes++;
    return handler(req, res);
  }, 8790);
  try {
    const app = spawn('nsh', ['test', '--target', process.env.NSH_TARGET ?? 'macos', '-v', 'test/tool-panel.test.tsx'], {
      cwd: path.join(REPO, 'studio'),
      stdio: 'inherit',
      env: { ...process.env, MOGA_SERVER: 'http://127.0.0.1:8790' },
    });
    const [code] = await once(app, 'exit');
    assert.equal(code, 0);
    const liveSet = () => fs.readFileSync(path.join(dir, desk), 'utf8');
    const retaken = liveSet();
    assert.ok((await compileTsx(dir, desk)).composition);
    assert.equal((retaken.match(/(?:radius|spread|opacity|w)=\{\[\{/g) ?? []).length, 6);
    await registry.run('undo', {}, ctx);
    const firstTake = liveSet();
    assert.notEqual(firstTake, retaken);
    const withoutRadius = (s: string) => s.replace(/radius=\{\[.*?\]\}/, '');
    assert.equal(withoutRadius(firstTake), withoutRadius(retaken));
    await registry.run('undo', {}, ctx);
    assert.equal(liveSet(), example('console'));
    const music = () => fs.readFileSync(path.join(dir, inputs), 'utf8');
    assert.ok((await compileTsx(dir, inputs)).composition);
    assert.match(music(), /radius=\{\[.*?at: .*?at: /);
    assert.match(music(), /id="lamp"[^>]*ease: 'hold'/);
    await registry.run('undo', {}, ctx);
    assert.match(music(), /radius=\{\[/);
    await registry.run('undo', {}, ctx);
    assert.equal(music(), example('inputs'));
    const bound = () => fs.readFileSync(path.join(dir, parameters), 'utf8');
    assert.match(bound(), /radius=\{\[/);
    assert.match(bound(), /spread=\{\[/);
    assert.match(bound(), /id="pulse"[^>]*opacity=\{\[/);
    assert.match(bound(), /id="bar"[^>]*opacity=\{\[/);
    assert.match(bound(), / w=\{\[/);
    assert.ok((await compileTsx(dir, parameters)).composition);
    await registry.run('undo', {}, ctx);
    assert.doesNotMatch(bound(), /id="bar"[^>]*opacity=\{\[/);
    assert.doesNotMatch(bound(), /id="pulse"[^>]*opacity=\{\[/);
    assert.match(bound(), /id="lamp"[^>]*opacity=\{\[[^>]*ease: 'hold'/);
    assert.match(bound(), /id="bar"[^>]* w=\{\[/);
    assert.match(bound(), /radius=\{\[/);
    await registry.run('undo', {}, ctx);
    assert.equal(bound(), example('linked'));
    assert.equal(writes, 10);
    assert.ok(heard, 'Music requested from the project during the take');
    const text = () => fs.readFileSync(path.join(dir, inline), 'utf8');
    assert.match(text(), /id="ring"[^>]*w=\{\[/);
    await registry.run('undo', {}, ctx);
    assert.doesNotMatch(text(), /id="ring"[^>]*w=\{\[/);
    const recorded = await compileTsx(dir, inline);
    assert.ok(recorded.composition, JSON.stringify(recorded.diagnostics));
    assert.match(fs.readFileSync(path.join(dir, inline), 'utf8'), /focusDistance=\{\[/);
    await registry.run('undo', {}, ctx);
    assert.equal(fs.readFileSync(path.join(dir, inline), 'utf8'), source);
    assert.equal(((await registry.run('tool_panel', {}, ctx)) as { mapping: string }).mapping, 'orbit');
    const dolly = await compileTsx(dir, shot);
    assert.ok(dolly.composition, JSON.stringify(dolly.diagnostics));
    assert.notEqual(fs.readFileSync(path.join(dir, shot), 'utf8'), camera);
    await registry.run('undo', {}, ctx);
    assert.equal(fs.readFileSync(path.join(dir, shot), 'utf8'), camera);
    const check = await compileTsx(dir, file);
    assert.ok(check.composition, JSON.stringify(check.diagnostics));
    const after = read();
    await registry.run('undo', {}, ctx);
    assert.notEqual(read(), after);
    assert.notEqual(read(), original);
    await registry.run('undo', {}, ctx);
    assert.equal(read(), original);
    console.log('Console and single-track retake, three recorded gestures, linked keys, eleven undos. Original TSX restored.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  for (const folder of [home, dir]) fs.rmSync(folder, { recursive: true, force: true });
}
