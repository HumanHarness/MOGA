// Measurement B: where the time of showing one baked lossless frame goes, and how many frames a second each part can
// carry. UV_THREADPOOL_SIZE=8 heavy node bench/live-or-bake/read-split.mjs > out.json
//
// Frames: real bakes of the scenarios (bench/preview-frames/scenarios.mjs), frame preview on, fast motion: one second of
// 4k-three-clips at bake scale 0.5 (1920 × 1080) and 1 (3840 × 2160), and one of 1080-grid (1920 × 1080). 30 frames each.
// Node, per frame, as ops/preview-rgba.ts readFrame does it: open, stat and read the file; SHA-256 of name and payload;
// zstd decompress into the sized buffer; restore the row prediction (MUP1). The file is in the page cache (it was just
// written and read once): a cold read from the SSD is not measured (purging the cache needs root).
// NSH's macOS WebView (the Studio's), per frame, along the stage's path (runtime/preview-frames.ts and baked.ts):
//   bridge: a message from the page to the app and back (the Studio sends the seek the other way: about half of it)
//   http:   fetch of /baked/rgba/<id> (the production route, which reads the file as above) until the response's
//           headers, then until arrayBuffer() has every byte; the server's own time for the request is kept beside it
//   mem:    the same bytes from memory over the same HTTP server (transfer alone)
//   image:  new ImageData(new Uint8ClampedArray(bytes)) (no copy) and, for reference, a real copy (slice)
//   put:    putImageData into the stage-sized canvas, then until a task after that frame's rendering runs
// Throughput: frames already in memory put on screen one per animation frame, and as fast as each is drawn; HTTP reads
// from disk with 1, 2, 4 and 8 at a time in the page; in Node, readFrame with 1, 2, 4 and 8 at a time (one thread, the
// zstd work on libuv's pool) and with 1, 2, 4 and 8 worker threads.
// Control: the same RGBA into a Metal texture (metal-upload.swift), when swiftc is present.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { makeProject, quantile, round } from './projects.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-read-split-'));
process.once('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.MOGA_HOME = path.join(tmp, 'home');
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { createStageHandler, listen } = await import('../../ops/stage-server.ts');
const { checksum, readFrame } = await import('../../ops/preview-rgba.ts');
const { stopCapture } = await import('../../ops/capture-mac.ts');
const zlib = await import('node:zlib');

const stats = (xs) => ({ p50: round(quantile(xs, 0.5)), p95: round(quantile(xs, 0.95)), max: round(Math.max(...xs)), n: xs.length });

// ------------------------------------------------------------------ frames
const SETS = [
  { name: '1080p footage (4k-three-clips @ 0.5)', scenario: '4k-three-clips', scale: 0.5, second: 6 },
  { name: '4K footage (4k-three-clips @ 1)', scenario: '4k-three-clips', scale: 1, second: 6 },
  { name: '1080p grid (1080-grid @ 1)', scenario: '1080-grid', scale: 1, second: 4 },
];
const contexts = new Map();
for (const set of SETS) {
  if (!contexts.has(set.scenario)) {
    const dir = path.join(tmp, set.scenario);
    makeProject(dir, set.scenario);
    contexts.set(set.scenario, createContext(dir));
  }
  const ctx = (set.ctx = contexts.get(set.scenario));
  const look = { composition: 'film', scale: set.scale, previewScale: 1, motion: 'fast', keep: 16, framePreview: true };
  await registry.run('bake', { ...look, seconds: [set.second] }, ctx);
  const st = await registry.run('bake_status', look, ctx);
  const part = st.frameParts.find((p) => p.second === set.second);
  assert.ok(part && part.files.every(Boolean), 'second baked whole');
  set.part = part;
  set.size = part.width * part.height * 4;
  set.files = part.files.map((id) => path.join(ctx.outDir, 'baked', 'frames', id + '.rgba.z'));
  set.bytes = set.files.map((f) => fs.statSync(f).size);
  console.error(`${set.name}: ${part.width}×${part.height}, ${(set.bytes.reduce((a, b) => a + b, 0) / 2 ** 20).toFixed(1)} MiB for 30 frames`);
}
stopCapture();

// ------------------------------------------------------------------ Node: the reader's steps
const MUP1 = 0x4d555031;
async function steps(file, size) {
  const t0 = performance.now();
  const handle = await fs.promises.open(file, 'r');
  await handle.stat();
  const bytes = await handle.readFile();
  await handle.close();
  const t1 = performance.now();
  const packed = bytes.subarray(32);
  assert.ok(checksum(file, packed).equals(bytes.subarray(0, 32)));
  const t2 = performance.now();
  const filtered = packed.length >= 8 && packed.readUInt32BE(0) === MUP1;
  const width = filtered ? packed.readUInt32LE(4) : 0;
  let px = await new Promise((ok, fail) =>
    zlib.zstdDecompress(filtered ? packed.subarray(8) : packed, { maxOutputLength: size, chunkSize: Math.max(64, size + 1) }, (e, b) => (e ? fail(e) : ok(b))),
  );
  const t3 = performance.now();
  if (filtered) {
    const pixels = new Uint32Array(px.buffer, px.byteOffset, px.byteLength / 4);
    const target = pixels.subarray(width);
    for (let i = 0; i < target.length; i++) target[i] = (target[i] + pixels[i]) | 0;
  }
  const t4 = performance.now();
  assert.equal(px.length, size);
  return { readMs: t1 - t0, shaMs: t2 - t1, zstdMs: t3 - t2, restoreMs: t4 - t3, totalMs: t4 - t0, filtered };
}
const node = {};
for (const set of SETS) {
  for (const f of set.files) await readFrame(f, set.size); // into the page cache, and the JIT warm
  const rows = [];
  for (let round_ = 0; round_ < 3; round_++) for (const f of set.files) rows.push(await steps(f, set.size));
  const whole = [];
  for (const f of set.files) {
    const t = performance.now();
    await readFrame(f, set.size);
    whole.push(performance.now() - t);
  }
  node[set.name] = {
    width: set.part.width,
    height: set.part.height,
    fileMiB: stats(set.bytes.map((b) => b / 2 ** 20)),
    predicted: rows.filter((r) => r.filtered).length / rows.length,
    ...Object.fromEntries(['readMs', 'shaMs', 'zstdMs', 'restoreMs', 'totalMs'].map((k) => [k, stats(rows.map((r) => r[k]))])),
    readFrameMs: stats(whole),
  };
}

// Node throughput: N reads at once in this thread, and N worker threads
async function concurrent(set, n, ms = 3000) {
  let done = 0,
    i = 0;
  const end = performance.now() + ms;
  const t = performance.now();
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (performance.now() < end) {
        assert.ok(await readFrame(set.files[i++ % set.files.length], set.size));
        done++;
      }
    }),
  );
  return round(done / ((performance.now() - t) / 1000), 1);
}
const workerSrc = path.join(tmp, 'reader.mjs');
fs.writeFileSync(
  workerSrc,
  `import { parentPort, workerData } from 'node:worker_threads';
const { readFrame } = await import(${JSON.stringify(new URL('../../ops/preview-rgba.ts', import.meta.url).href)});
const { files, size, until, offset } = workerData;
let done = 0, i = offset;
while (Date.now() < until) { if (!(await readFrame(files[i++ % files.length], size))) throw new Error('read failed'); done++; }
parentPort.postMessage(done);`,
);
async function workers(set, n, ms = 3000) {
  const t = performance.now();
  const until = Date.now() + ms;
  const counts = await Promise.all(
    Array.from(
      { length: n },
      (_, k) =>
        new Promise((ok, fail) => {
          const w = new Worker(workerSrc, { workerData: { files: set.files, size: set.size, until, offset: k * 7 } });
          w.once('message', ok);
          w.once('error', fail);
        }),
    ),
  );
  return round(counts.reduce((a, b) => a + b, 0) / ((performance.now() - t) / 1000), 1);
}
const nodeThroughput = {};
for (const set of SETS) {
  nodeThroughput[set.name] = { oneThread: {}, workers: {} };
  for (const n of [1, 2, 4, 8]) {
    nodeThroughput[set.name].oneThread[n] = await concurrent(set, n);
    nodeThroughput[set.name].workers[n] = await workers(set, n);
  }
  console.error(`${set.name}: node ${JSON.stringify(nodeThroughput[set.name])}`);
}

// ------------------------------------------------------------------ Metal control
let metal = null;
try {
  const bin = path.join(tmp, 'metal-upload');
  execFileSync('swiftc', ['-O', new URL('metal-upload.swift', import.meta.url).pathname, '-o', bin], { stdio: 'ignore' });
  metal = {};
  for (const set of SETS) {
    const raw = path.join(tmp, 'frame.rgba');
    fs.writeFileSync(raw, await readFrame(set.files[0], set.size));
    metal[set.name] = JSON.parse(execFileSync(bin, [raw, String(set.part.width), String(set.part.height)]).toString());
  }
} catch (e) {
  console.error('metal control skipped: ' + e.message);
}

// ------------------------------------------------------------------ the WebView
const memory = new Map();
const serverMs = new Map();
let current = SETS[0];
const html = fs
  .readFileSync(new URL('../../runtime/stage.html', import.meta.url), 'utf8')
  .replace('</body>', '<script type="module" src="/trial/stage.js"></script></body>');
const driver = fs.readFileSync(new URL('read-split-stage.mjs', import.meta.url));
const handlers = new Map([...contexts].map(([k, ctx]) => [k, createStageHandler(ctx.project)]));
const web = [];
let failure, proc;
const todo = [...SETS];
const receive = async (req) => {
  let s = '';
  for await (const chunk of req) s += chunk;
  return s;
};
const server = await listen(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/runtime/trial.html') return res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(html);
    if (url.pathname === '/trial/stage.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(driver);
    if (url.pathname === '/trial/next') {
      const set = todo.shift();
      if (!set) return res.end(JSON.stringify({ done: true }));
      current = set;
      memory.clear();
      serverMs.clear();
      for (const [i, f] of set.files.entries()) memory.set(set.part.files[i], await readFrame(f, set.size));
      return res.end(JSON.stringify({ name: set.name, part: set.part }));
    }
    const mem = /^\/trial\/mem\/([0-9a-f]{64})$/.exec(url.pathname);
    if (mem) {
      const b = memory.get(mem[1]);
      return res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': b.length, 'cache-control': 'no-store' }).end(b);
    }
    if (url.pathname === '/trial/server') return res.end(JSON.stringify(Object.fromEntries(serverMs)));
    if (url.pathname === '/trial/result') {
      web.push({ name: current.name, ...JSON.parse(await receive(req)) });
      console.error(`${current.name}: web view measured`);
      return res.end('ok');
    }
    if (url.pathname === '/trial/error') throw new Error(await receive(req));
    const raw = /^\/baked\/rgba\/([0-9a-f]{64})$/.exec(url.pathname);
    if (raw) {
      const t = performance.now();
      res.once('finish', () => serverMs.set(raw[1] + ':' + url.searchParams.get('k'), round(performance.now() - t)));
    }
    handlers.get(current.scenario)(req, res);
  } catch (e) {
    failure ??= e;
    console.error(e);
    res.writeHead(500).end(String(e));
    proc?.kill();
  }
});
const url = 'http://127.0.0.1:' + server.address().port + '/runtime/trial.html';
const app = path.join(tmp, 'app');
fs.mkdirSync(app);
fs.writeFileSync(
  path.join(app, 'nsh.json'),
  JSON.stringify({
    name: 'Frame read trial',
    id: 'app.moga.framereadtrial',
    version: '0.1.0',
    capabilities: { webview: { hosts: ['*'] }, network: { hosts: ['*'] } },
  }),
);
fs.writeFileSync(
  path.join(app, 'App.tsx'),
  `import {mount,signal,Text,View,WebView} from 'nsh';
let web;
const state = signal('running');
function heard(e) {
  if (e.data === 'finished') state.set('finished');
  if (e.data.startsWith('ping ')) web.postMessage('pong ' + e.data.slice(5));
}
mount(() => <View class="flex-1">
  <WebView class="flex-1" src="${url}" ref={r => web = r} onMessage={heard}/>
  <Text>{state()}</Text>
</View>);`,
);
fs.writeFileSync(
  path.join(app, 'read.test.tsx'),
  `import {open,test} from 'nsh/test';
test('frame reads', async () => {
  const app = await open('./App.tsx', {width:1920,height:1080,network:'live'});
  await app.waitFor('text:finished', {timeout:900000});
}, 910000);`,
);
try {
  proc = spawn('nsh', ['test', '--target', 'macos', '-j1', 'read.test.tsx'], { cwd: app, stdio: ['ignore', 2, 2] });
  const code = await new Promise((ok, fail) => {
    proc.once('error', fail);
    proc.once('close', ok);
  });
  if (failure) throw failure;
  assert.equal(code, 0);
  assert.equal(web.length, SETS.length);
} finally {
  server.closeAllConnections();
  server.close();
  for (const ctx of contexts.values()) await ctx.renderer?.close?.();
}
console.log(
  JSON.stringify({
    machine: { cpu: os.cpus()[0].model, memGiB: os.totalmem() / 2 ** 30, os: os.release(), uvThreads: process.env.UV_THREADPOOL_SIZE ?? 4 },
    node,
    nodeThroughput,
    metal,
    web,
  }),
);
process.exit(0);
