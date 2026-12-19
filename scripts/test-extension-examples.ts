// The example extensions that draw their own view, in the real Studio on this computer (studio/test/extension-examples.test.tsx):
//   node scripts/test-extension-examples.ts        pictures go to out/studio-nsh/example-*.png
// Everything is in temporary folders: the project and the MOGA home. macOS only so far.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { MANIFEST_FILE, readManifest } from '../core/extension-manifest.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createHandler, listen } from '../server/http.ts';
import { REPO, tmpProject } from '../test/helpers.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-examples-test-'));
process.env.MOGA_HOME = home;
process.env.MOGA_FILE_MANAGER = 'off'; // opens no Finder or Explorer window (ops/reveal.ts)
const dir = tmpProject();
const ctx = createContext(dir);
const film = path.join(dir, 'compositions/gust.tsx');
const original = `export default (
  <Composition id="gust" width={960} height={540} fps={30} duration={4} background="#101018">
    <Camera id="lens" x={480} y={270} roll={0} />
    <Text id="words" x={480} y={[{ at: 0, value: 420 }, { at: 1, value: 360, ease: "out" }, { at: 3, value: 400 }]} text="Northern lights" size={64} color="#ffffff" />
  </Composition>
);
`;
const read = () => fs.readFileSync(film, 'utf8');
/** Stands in for a ComfyUI: one workflow in its history, and a run is done at the third look. */
const asked: { words?: string; seed?: number }[] = [];
let looks = 0;
const graph = (text: string, seed: number) => ({
  3: { class_type: 'KSampler', inputs: { seed, steps: 20, model: ['4', 0] } },
  6: { class_type: 'CLIPTextEncode', inputs: { text, clip: ['4', 1] }, _meta: { title: 'Positive prompt' } },
});
const ran = (id: string, g: object) => ({
  [id]: {
    prompt: [1, id, g, {}, ['9']],
    outputs: { 9: { images: [{ filename: 'fox_00001_.png', subfolder: '', type: 'output' }] } },
    status: { status_str: 'success', messages: [] },
  },
});
const comfy = http.createServer(async (req, res) => {
  const u = new URL(req.url!, 'http://x');
  let body = '';
  for await (const c of req) body += c;
  const json = (v: unknown) => void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (u.pathname === '/history') return json(ran('old', graph('a red fox in the snow', 5)));
  if (u.pathname === '/prompt') {
    const { prompt } = JSON.parse(body) as { prompt: ReturnType<typeof graph> };
    asked.push({ words: prompt[6].inputs.text, seed: prompt[3].inputs.seed });
    looks = 0;
    return json({ prompt_id: 'new', number: 2, node_errors: {} });
  }
  if (u.pathname === '/history/new') return json(++looks < 3 ? {} : ran('new', graph('', 0)));
  if (u.pathname === '/queue') return json({ queue_running: [[2, 'new']], queue_pending: [] });
  if (u.pathname === '/view') return void res.writeHead(200, { 'content-type': 'image/png' }).end(fs.readFileSync(path.join(REPO, 'studio/art/app-icon.png')));
  res.writeHead(404).end();
});
const lens = () => /<Camera[^>]*>/.exec(read())![0];
const words = () => /<Text[^>]*>/.exec(read())![0];
const steps: Record<string, () => void> = {
  swayed: () => {
    for (const attr of ['x', 'y', 'roll']) assert.match(lens(), new RegExp(`\\b${attr}=\\{\\[`), `${attr} is keyframes`);
  },
  still: () => assert.match(lens(), /x=\{480\}.*y=\{270\}/s, 'it stands where it stood'),
  lit: () => assert.match(read(), /<Shader[^]*id="aurora"[^]*uHeight=\{0\.32\}/),
  violet: () => {
    assert.match(read(), /uLow="#ff5fd2"/, 'the selected one is adjusted');
    fs.writeFileSync(film, original);
  },
  eased: () => {
    assert.match(words(), /value: 360, ease: \[0\.34, 1\.56, 0\.64, 1\]/, 'the ready curve is on the first segment');
    assert.match(words(), /value: 400, ease: \[0\.34, 1\.56, 0\.64, 1\]/, 'and on the second');
  },
  one: () => {
    assert.match(words(), /value: 360, ease: \[0\.34, 1\.56, 0\.64, 1\]/, 'the first segment keeps its curve');
    assert.match(words(), /value: 400, ease: \[/);
    assert.doesNotMatch(words(), /value: 400, ease: \[0\.34, 1\.56/, 'the second has the dragged one');
    fs.writeFileSync(film, original);
  },
  made: () => {
    assert.equal(asked.length, 1, 'the workflow ran again');
    assert.equal(asked[0]!.words, 'a red fox in the snow');
    assert.notEqual(asked[0]!.seed, 5, 'with another seed');
    assert.match(read(), /<Image id="comfy"[^>]* src="media\/fox_00001_\.png"/);
    assert.ok(fs.existsSync(path.join(dir, 'media/fox_00001_.png')));
    asked.length = 0;
    fs.rmSync(path.join(dir, 'media/fox_00001_.png'));
    fs.writeFileSync(film, original);
  },
};

try {
  fs.writeFileSync(film, original);
  fs.mkdirSync(path.join(REPO, 'out/studio-nsh'), { recursive: true });
  await new Promise<void>((ok, no) => comfy.once('error', no).listen(8188, '127.0.0.1', ok));
  for (const name of ['handheld', 'aurora', 'ease', 'comfyui']) {
    const folder = path.join(REPO, 'examples/extensions', name);
    const { id, grants } = readManifest(fs.readFileSync(path.join(folder, MANIFEST_FILE), 'utf8'));
    await registry.run('install_extension', { path: folder }, ctx);
    await registry.run('enable_extension', { id, operations: grants.operations, hosts: grants.network }, ctx);
  }
  const handler = createHandler(ctx.project, { registry, ctx });
  const failures: string[] = [];
  const done: string[] = [];
  const server = await listen((req, res) => {
    const step = /^\/test\/(\w+)$/.exec(req.url ?? '')?.[1];
    if (!step) return handler(req, res);
    try {
      steps[step]!();
      done.push(step);
      res.end('ok');
    } catch (e) {
      failures.push(`${step}: ${(e as Error).message}`);
      res.writeHead(500).end();
    }
  }, 8790);
  try {
    const app = spawn('nsh', ['test', '--target', 'macos', '-v', 'test/extension-examples.test.tsx'], {
      cwd: path.join(REPO, 'studio'),
      stdio: 'inherit',
      env: { ...process.env, MOGA_SERVER: 'http://127.0.0.1:8790' },
    });
    const [status] = await once(app, 'exit');
    assert.deepEqual(failures, []);
    const theme = Object.keys(steps);
    assert.deepEqual(done, [...theme, ...theme], 'every step of both themes was asked for and passed');
    assert.equal(status, 0);
    console.log(
      'The camera swayed and stood still again, the aurora was added and adjusted, curves went onto keyframes, a ComfyUI workflow ran again, in both themes.',
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  comfy.closeAllConnections();
  comfy.close();
  await ctx.renderer.close();
  for (const f of [home, dir]) fs.rmSync(f, { recursive: true, force: true });
}
