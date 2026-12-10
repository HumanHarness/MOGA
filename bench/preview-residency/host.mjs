// Replay a single outstanding Studio frame message at a time through the real Stage host.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { execFileSync } from 'node:child_process';
import { instrument } from './observe.mjs';
import { pointer } from './pointer.mjs';
import { webkit } from 'playwright';
import { createContext } from '../../ops/context.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';

const project = path.resolve(process.argv[2]);
const rounds = Number(process.argv[3] ?? 5);
const landings = process.argv.includes('--landings');
const usePointer = landings || process.argv.includes('--pointer');
const ctx = createContext(project);
// Serve the original experiment's module for the RGBA control, with the same Stage server and data.
const segment = stripTypeScriptTypes(execFileSync('git', ['show', '1ce2082f:runtime/baked.ts'], { encoding: 'utf8' }));
const control = stripTypeScriptTypes(execFileSync('git', ['show', 'b7223bcd:runtime/baked.ts'], { encoding: 'utf8' }));
const handle = createStageHandler(ctx.project);
let moduleOverride;
const server = await listen((req, res) => {
  if (moduleOverride && req.url === '/runtime/baked.ts') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(moduleOverride);
    return;
  }
  return handle(req, res);
}, 0);
const base = 'http://127.0.0.1:' + server.address().port;
const rows = [];

function processes() {
  const ps = execFileSync('ps', ['-axo', 'pid=,rss=,comm='], { encoding: 'utf8' });
  const web = [],
    vt = [];
  for (const line of ps.split('\n')) {
    const owner = /ms-playwright\/webkit-/.test(line) ? web : /\/VTDecoderXPCService$/.test(line) ? vt : null;
    if (owner) owner.push(line.trim().split(/\s+/, 2).map(Number));
  }
  return { web, vtRSS: vt.reduce((sum, [, rss]) => sum + rss / 1024, 0) };
}

async function journey(scale) {
  const loadStart = performance.now();
  const load = { type: 'load', composition: 'promo', group: 'world', theme: 'light', motion: 'off', bakeScale: scale, previewScale: scale };
  await window.ask(load, 'loaded');
  const loadMs = performance.now() - loadStart;
  const traces = {};
  let request = 0;
  async function seek(n) {
    const msg = await window.ask({ type: 'frame', t: n / 30, request: ++request }, 'shown');
    if (msg.t !== n / 30) throw Error('wrong time');
  }
  async function trace(name, seq) {
    let immediate = 0;
    const times = [];
    const hits = counts.hits;
    for (const n of seq) {
      const start = performance.now();
      await seek(n);
      times.push(performance.now() - start);
      if (visible()) immediate++;
    }
    const end = performance.now();
    await settle();
    const settleMs = performance.now() - end;
    times.sort((a, b) => a - b);
    traces[name] = { frames: seq.length, immediate, hits: counts.hits - hits, p95: times[Math.ceil(times.length * 0.95) - 1], settleMs };
  }
  const forward = Array.from({ length: 40 }, (_, i) => 10 + i);
  await trace('first', forward);
  await trace('reverse', [...forward].reverse());
  const trim = [27, 28, 29, 30, 31, 32, 31, 30, 29, 28];
  await trace('trim', Array.from({ length: 4 }, () => trim).flat());
  const marks = [14, 129, 33, 124];
  await trace('marksFirst', marks);
  await trace('marksRepeat', Array.from({ length: 8 }, () => marks).flat());
  const wide = Array.from({ length: 40 }, (_, i) => [0, 120, 30][i % 3] + ((i * 7) % 30));
  await trace('wide', wide);
  // Visit a marker, hold until it is exact, pause briefly to inspect it, then choose the next.
  // These targets differ from the rapid bookmark loop. Earlier drags may have displayed some of them.
  const stops = [9, 131, 36, 126];
  for (const [name, seq] of [
    ['holdFirst', stops],
    ['holdRepeat', [...stops, ...stops, ...stops]],
  ]) {
    const ms = [];
    let immediate = 0;
    const hits = counts.hits;
    for (const n of seq) {
      const start = performance.now();
      await seek(n);
      if (visible()) immediate++;
      await settle();
      ms.push(performance.now() - start);
      await new Promise((r) => setTimeout(r, 120));
    }
    ms.sort((a, b) => a - b);
    traces[name] = { frames: seq.length, immediate, hits: counts.hits - hits, p95: ms[Math.ceil(ms.length * 0.95) - 1], median: ms[Math.floor(ms.length / 2)] };
  }
  // A person can inspect the picture long enough for the Stage to release its idle decoders.
  await new Promise((r) => setTimeout(r, 2400));
  const start = performance.now(),
    hits = counts.hits;
  await seek(stops[0]);
  const immediate = Number(visible());
  await settle();
  traces.afterIdle = { frames: 1, immediate, hits: counts.hits - hits, p95: performance.now() - start };
  await window.ask({ type: 'follow', picks: [{ scene: 'world', layer: 'scrub-clip' }] }, 'boxes');
  await trace('selectedTrim', Array.from({ length: 4 }, () => trim).flat());
  return { loadMs, traces, counts: structuredClone(counts) };
}

// Start at the frame the hand just released. Web Audio gets a real click in every mode.
async function playFromHead() {
  await ask({ type: 'follow', picks: [] }, 'boxes');
  for (const n of [33, 31, 29, 27]) {
    await ask({ type: 'frame', t: n / 30, request: n }, 'shown');
    await settle();
  }
  await window.benchPlayGesture();
  const frames = [],
    at = [];
  let exact = 0;
  const onTime = ({ detail }) => {
    if (detail.type === 'time') {
      frames.push(Math.round(detail.t * 30));
      at.push(performance.now());
      if (visible()) exact++;
    }
  };
  addEventListener('bench-reply', onTime);
  const start = performance.now();
  try {
    await ask({ type: 'play', t: 27 / 30 }, 'time');
    await new Promise((r) => setTimeout(r, 900));
    await ask({ type: 'pause' }, 'paused');
  } finally {
    removeEventListener('bench-reply', onTime);
  }
  if (frames.length < 2) throw Error('no playback');
  return {
    shown: frames.length,
    immediate: exact,
    startMs: at[0] - start,
    skipped: frames.at(-1) - frames[0] + 1 - frames.length,
    maxInterval: Math.max(...at.slice(1).map((v, i) => v - at[i])),
  };
}
async function verifyPixels({ scale, mode }) {
  await window.ask({ type: 'follow', picks: [] }, 'boxes');
  const hits = counts.hits;
  const marks = [14, 129, 33, 124];
  // Untimed pixel checks include a repeated working set where references actually satisfy the draw.
  const hashes = [];
  for (const n of [...marks, ...marks]) {
    await window.ask({ type: 'frame', t: n / 30, request: n }, 'shown');
    await settle();
    const cv = document.querySelector('canvas.baked');
    if (cv.width !== 1920 * scale || cv.height !== 1080 * scale) throw Error('wrong dimensions');
    const data = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join(''));
  }
  if (mode === 'refs' && counts.hits === hits) throw Error('pixel verification missed the cache');
  return hashes;
}
try {
  for (let round = 0; round < rounds; round++)
    for (const scale of landings ? [1] : round % 2 ? [1, 0.25] : [0.25, 1]) {
      const modes = usePointer ? ['segment', 'refs'] : ['segment', 'ram', 'refs'];
      const offset = (round + (scale === 1 ? 1 : 0)) % modes.length;
      for (const mode of [...modes.slice(offset), ...modes.slice(0, offset)]) {
        moduleOverride = mode === 'ram' ? control : mode === 'segment' ? segment : undefined;
        const startRSS = processes();
        const before = new Set(startRSS.web.map(([pid]) => pid));
        let vtPeakRSS = startRSS.vtRSS;
        const browser = await webkit.launch();
        let peakRSS = 0,
          peakProcesses = 0;
        const sample = () => {
          const { web, vtRSS } = processes();
          vtPeakRSS = Math.max(vtPeakRSS, vtRSS);
          const own = web.filter(([pid]) => !before.has(pid));
          peakRSS = Math.max(
            peakRSS,
            own.reduce((sum, [, rss]) => sum + rss / 1024, 0),
          );
          peakProcesses = Math.max(peakProcesses, own.length);
        };
        const timer = setInterval(sample, 200);
        try {
          const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
          const errors = [];
          page.on('pageerror', (e) => errors.push(e.message));
          page.on('response', (r) => {
            if (r.status() >= 400 && /baked|footage/.test(r.url())) errors.push(r.status() + ' ' + r.url());
          });
          await page.exposeFunction('benchPlayGesture', () => page.mouse.click(8, 8));
          await page.addInitScript(instrument);
          await page.goto(base + '/runtime/stage.html?frameCache=' + mode);
          const result = usePointer ? await page.evaluate(pointer, { scale, landings }) : await page.evaluate(journey, scale);
          if (!usePointer) result.traces.playFromHead = await page.evaluate(playFromHead);
          sample();
          clearInterval(timer);
          result.hashes = await page.evaluate(verifyPixels, { scale, mode });
          assert.deepEqual([...errors, ...result.counts.errors], []);
          assert.ok(result.counts.peakCharge <= 32 * 1024 ** 2 && result.counts.peak <= 96);
          assert.equal(result.counts.hits > 0, mode === 'refs');
          if (!landings) assert.equal(result.traces.selectedTrim.hits, 0);
          if (!usePointer) assert.equal(result.traces.afterIdle.hits, 0);
          assert.equal(result.counts.reads > 0, mode === 'ram');
          assert.equal(new Set(result.hashes).size, 4);
          const other = rows.find((r) => r.scale === scale);
          if (other) assert.deepEqual(result.hashes, other.hashes);
          rows.push({ round, scale, mode, peakRSS, peakProcesses, vtStartRSS: startRSS.vtRSS, vtPeakRSS, ...result });
          fs.writeFileSync(
            landings ? 'out/ref-landings.json' : usePointer ? 'out/ref-pointer.json' : 'out/ref-host-guarded.json',
            JSON.stringify(rows, null, 2),
          );
          console.log(round, scale, mode, peakRSS, peakProcesses, JSON.stringify(result.traces));
        } finally {
          clearInterval(timer);
          await browser.close();
        }
      }
    }
} finally {
  server.close();
  await ctx.renderer.close();
}
