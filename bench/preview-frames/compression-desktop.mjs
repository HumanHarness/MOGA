// Run with nsh, ffmpeg and the project's dependencies available. One actual NSH WebView and one capture view.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-nsh-codecs-'));
process.once('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.MOGA_HOME = path.join(tmp, 'home');
process.env.MOGA_FRAME_PREVIEW = process.env.MOGA_CAPTURE_VIEWS = '1';
// Keep both complete implementations loaded, including their own readers. Only the benchmark's
// imports from the operation and stage are routed through this switch. No production codec override.
const repo = path.resolve(import.meta.dirname, '../..');
const base = '6f1af756';
for (const name of ['preview-rgba.ts', 'bake-frames.ts'])
  fs.writeFileSync(path.join(tmp, name), execFileSync('git', ['show', base + ':ops/' + name], { cwd: repo }));
const currentBake = pathToFileURL(path.join(repo, 'ops/bake-frames.ts')).href;
const currentRead = pathToFileURL(path.join(repo, 'ops/preview-rgba.ts')).href;
const shim = pathToFileURL(path.join(fs.realpathSync(tmp), 'compare.mjs')).href;
fs.writeFileSync(
  new URL(shim),
  `
  export * from "${currentBake}";
  export * from "${currentRead}";
  import * as before from './bake-frames.ts';
  import * as old from './preview-rgba.ts';
  import * as after from "${currentBake}";
  import * as current from "${currentRead}";
  export function feedBakeFrames(o) { return (globalThis.baselineTrial ? before : after).feedBakeFrames(o); }
  export function readFrame(...args) { return (globalThis.baselineTrial ? old : current).readFrame(...args); }`,
);
const { encodeFrame, checksum } = await import(shim);
registerHooks({
  resolve(spec, context, next) {
    const r = next(spec, context);
    const caller = context.parentURL ?? '';
    const route = caller.endsWith('/ops/registry/bake.ts') || caller.endsWith('/ops/stage-server.ts') || caller.endsWith('/compression-fixture.mjs');
    return route && (r.url === currentBake || r.url === currentRead) ? { ...r, url: shim } : r;
  },
});
const { capture, stopCapture } = await import('../../ops/capture-mac.ts');
const { createStageHandler, listen } = await import('../../ops/stage-server.ts');
const { project, scenes, scales, bake, frame } = await import('./compression-fixture.mjs');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ctx = project(tmp);
const stage = createStageHandler(ctx.project);
const html = fs
  .readFileSync(new URL('../../runtime/stage.html', import.meta.url), 'utf8')
  .replace('</body>', '<script type="module" src="/trial/stage.js"></script></body>');
const driver = fs.readFileSync(new URL('compression-stage.mjs', import.meta.url));
const reference = new Map();
const pack = promisify(zlib.zstdCompress);
async function baselineEncode(file, px) {
  const bytes = await pack(px, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 } });
  return Buffer.concat([checksum(file, bytes), bytes]);
}
let server, proc, current, failure;
const report = [];
const todo = [];
const codecs = ['baseline', 'candidate'];
for (let round = -1; round < 6; round++)
  for (const scene of scenes)
    for (const scale of scales) {
      for (const codec of round % 2 ? codecs.toReversed() : codecs) todo.push({ round, scene, scale, codec });
    }
try {
  // Hash independent native captures outside timed runs. Failing a capture or returning a wrong canvas fails the run.
  const cap = capture();
  const draw = cap.frames.bind(cap);
  let hashes, background;
  cap.frames = (url, w, h, fit, ns, views, got, signal) =>
    draw(
      url,
      w,
      h,
      fit,
      ns,
      views,
      (n, w, h, px) => {
        hashes[n] = sha(px);
        const start = 4 * (Math.floor(h * 0.65) * w + Math.floor(w * 0.65));
        background.add(sha(px.subarray(start, start + Math.floor(w * 0.3) * 4)));
        return got(n, w, h, px);
      },
      signal,
    );
  for (const scene of scenes)
    for (const scale of scales) {
      hashes = [];
      background = new Set();
      await bake(ctx, scene, scale);
      assert.equal(new Set(hashes).size, 8);
      if (scene === 'footage') assert.ok(background.size > 1, 'video source must move outside all overlays');
      reference.set(scene + scale, hashes);
    }
  cap.frames = draw;
  const receive = async (req) => {
    let s = '';
    for await (const chunk of req) s += chunk;
    return s;
  };
  server = await listen(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/runtime/trial.html') res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(html);
      else if (url.pathname === '/trial/stage.js') res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(driver);
      else if (url.pathname === '/trial/next') {
        const trial = todo.shift();
        if (!trial) return res.end(JSON.stringify({ done: true }));
        const { scene, scale, codec } = trial;
        globalThis.baselineTrial = codec === 'baseline';
        const { part, ms } = await bake(ctx, scene, scale);
        current = { ...trial, bakeMs: ms, predicted: 0, bytes: 0, encodeMs: [], readMs: [], requests: [], part };
        for (const n of [6, 2, 5]) {
          const t = performance.now();
          const px = await frame(ctx, part, n);
          current.readMs.push(performance.now() - t);
          assert.equal(sha(px), reference.get(scene + scale)[n]);
          const file = path.join(ctx.outDir, 'baked/frames', part.files[n] + '.rgba.z');
          const start = performance.now();
          const encoded = await (codec === 'baseline' ? baselineEncode(file, px) : encodeFrame(file, px, part.width));
          current.encodeMs.push(performance.now() - start);
          assert.ok(encoded.equals(fs.readFileSync(file)));
        }
        for (const id of part.files) {
          const file = path.join(ctx.outDir, 'baked/frames', id + '.rgba.z');
          current.bytes += fs.statSync(file).size;
          const fd = fs.openSync(file, 'r');
          try {
            const tag = Buffer.alloc(4);
            fs.readSync(fd, tag, 0, 4, 32);
            if (tag.toString() === 'MUP1') current.predicted++;
          } finally {
            fs.closeSync(fd);
          }
        }
        res.end(JSON.stringify({ scene, scale, part, index: todo.length }));
      } else if (url.pathname === '/trial/result') {
        const displayed = JSON.parse(await receive(req));
        const { scene, scale, part } = current;
        for (const { n, hash } of displayed) assert.equal(hash, reference.get(scene + scale)[n]);
        const ids = current.requests.map((id) => part.files.indexOf(id));
        assert.deepEqual(
          ids.filter((n) => n !== 0),
          [6, 2, 5],
        );
        const { part: _, requests: __, ...row } = current;
        row.diskMs = displayed.slice(1, 4).map((s) => s.ms);
        row.ramMs = displayed.at(-1).ms;
        if (row.round >= 0) report.push(row);
        res.end('ok');
      } else if (url.pathname === '/trial/error') {
        throw new Error(await receive(req));
      } else {
        const read = /^\/baked\/rgba\/([0-9a-f]{64})$/.exec(url.pathname);
        if (read) current.requests.push(read[1]);
        stage(req, res);
      }
    } catch (e) {
      failure ??= e;
      console.error(e);
      res.writeHead(500).end(JSON.stringify({ error: String(e) }));
      proc?.kill();
    }
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/runtime/trial.html';
  fs.writeFileSync(
    path.join(tmp, 'nsh.json'),
    JSON.stringify({
      name: 'Frame codec trial',
      id: 'app.moga.framecodectrial',
      version: '0.1.0',
      capabilities: { webview: { hosts: ['*'] }, network: { hosts: ['*'] } },
    }),
  );
  fs.writeFileSync(
    path.join(tmp, 'App.tsx'),
    `import {mount,signal,Text,View,WebView} from 'nsh';
let web;
const state = signal('running');
function heard(e) {
  if (e.data === 'finished') state.set('finished');
  if (e.data.startsWith('seek ')) web.postMessage(JSON.stringify({type:'frame', t:Number(e.data.slice(5))}));
}
mount(() => <View class="flex-1">
  <Text>{state()}</Text>
  <WebView class="flex-1" src="${url}" ref={r => web = r} onMessage={heard}/>
</View>);`,
  );
  fs.writeFileSync(
    path.join(tmp, 'codec.test.tsx'),
    `import {open,test} from 'nsh/test';
test('native frame scrubs', async () => {
  const app = await open('./App.tsx', {width:1280,height:800,network:'live'});
  await app.waitFor('text:finished', {timeout:300000});
}, 310000);`,
  );
  proc = spawn('nsh', ['test', '--target', 'macos', '-j1', 'codec.test.tsx'], { cwd: tmp, stdio: ['ignore', 2, 2] });
  const code = await new Promise((ok, fail) => {
    proc.once('error', fail);
    proc.once('close', ok);
  });
  if (failure) throw failure;
  assert.equal(code, 0);
  assert.equal(report.length, 6 * scenes.length * scales.length * codecs.length);
  console.log(JSON.stringify(report));
} finally {
  server?.closeAllConnections();
  server?.close();
  stopCapture();
  await ctx.renderer.close();
}
