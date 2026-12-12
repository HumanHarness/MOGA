// Measurement A, live: every frame the Studio's stage draws while it plays, frame preview and background baking off.
//   heavy node bench/live-or-bake/live.mjs [--window 1920x1080] [--runs 4k-three-clips@0.5,1080-grid@1] [--passes 2] > out.json
// With --baked, the whole film is baked first (frame preview, as the Studio bakes it) and handed to the stage as the
// Studio hands it (studio/features/bake-preview.ts: "baked" with each second's key, then "frame-parts"), so it plays
// every second from baked frames read through the stage server's /baked/rgba route.
//
// The stage is the Studio's own: runtime/stage.html with runtime/host.ts, in NSH's macOS WebView (the WKWebView the
// desktop Studio previews in), in a visible window, not headless. The page is driven with the messages the Studio sends
// it (studio/features/preview-stage.ts: load with motion "fast", previewScale and bakeScale, then play from 0), and
// nothing is baked: the project has no baked frames and no frame parts are handed to the stage.
// For every frame the clock draws, live-stage.mjs records how long it took from the animation frame that asked for it
// until the work of that frame was done (a task posted from the frame runs after its style, layout and paint), whether
// every video layer showed its own decoded frame, and which frames the clock skipped. One pass warms the decoders and
// the page; --passes more are recorded. Studio's UI around the stage is not drawn here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { RUNS, PROMO_RUNS, HEAVY_RUNS, runName, makeProject } from './projects.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const [W, H] = opt('--window', '1920x1080').split('x').map(Number);
const PASSES = Number(opt('--passes', 2));
const only = opt('--runs', '')?.split(',').filter(Boolean);
const BAKED = args.includes('--baked');
const runs = (only.length ? [...RUNS, ...PROMO_RUNS, ...HEAVY_RUNS] : RUNS).filter((r) => !only.length || only.includes(runName(r)));
assert.ok(runs.length, 'no run selected');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-live-or-bake-'));
process.once('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.MOGA_HOME = path.join(tmp, 'home');
process.env.MOGA_FRAME_PREVIEW = '0';
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { bakeVariant } = await import('../../core/bake-key.ts');
const { stopCapture } = await import('../../ops/capture-mac.ts');
const { createStageHandler, listen } = await import('../../ops/stage-server.ts');

const projects = new Map();
for (const r of runs)
  if (!projects.has(r.scenario)) {
    const dir = path.join(tmp, r.scenario);
    makeProject(dir, r.scenario);
    const ctx = createContext(dir);
    const c = ctx.project.compiled({ composition: r.composition ?? 'film' });
    projects.set(r.scenario, { ctx, handler: createStageHandler(ctx.project), fps: c.meta.fps, frames: c.frames });
  }
/** Each run's bake, when --baked: the parts and keys the Studio would hand the stage, and what the bake took. */
const bakes = new Map();
if (BAKED) {
  for (const r of runs) {
    const { ctx } = projects.get(r.scenario);
    const look = {
      composition: r.composition ?? 'film',
      theme: r.theme ?? 'dark',
      scale: r.scale,
      previewScale: 1,
      motion: r.motion ?? 'fast',
      keep: 64,
      framePreview: true,
    };
    const t = performance.now();
    const baked = await registry.run('bake', look, ctx);
    const st = await registry.run('bake_status', look, ctx);
    const parts = st.frameParts ?? baked.frameParts;
    const seconds = Object.fromEntries(parts.map((p) => [p.second, p.segment]));
    bakes.set(runName(r), {
      parts,
      bakeKeys: { variant: bakeVariant(look.theme, look.motion, r.scale, 1, ''), seconds },
      bake: { ms: Math.round(performance.now() - t), drawn: baked.drawn, frames: parts.reduce((n, p) => n + p.files.filter(Boolean).length, 0) },
    });
    console.error(`${runName(r)}: baked ${bakes.get(runName(r)).bake.frames} frames in ${Math.round((performance.now() - t) / 1000)} s`);
  }
  stopCapture();
}

const html = fs
  .readFileSync(new URL('../../runtime/stage.html', import.meta.url), 'utf8')
  .replace('</body>', '<script type="module" src="/trial/stage.js"></script></body>');
const driver = fs.readFileSync(new URL('live-stage.mjs', import.meta.url));
const todo = runs.map((r, i) => ({ ...r, index: i, passes: PASSES }));
const report = [];
let current = null;
let failure;
let proc;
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
      const run = todo.shift();
      if (!run) return res.end(JSON.stringify({ done: true }));
      current = { ...run, ...projects.get(run.scenario) };
      return res.end(JSON.stringify({ index: run.index }));
    }
    if (url.pathname === '/trial/current')
      return res.end(
        JSON.stringify({
          scenario: current.scenario,
          composition: current.composition ?? 'film',
          motion: current.motion ?? 'fast',
          theme: current.theme ?? 'dark',
          scale: current.scale,
          passes: current.passes,
          fps: current.fps,
          frames: current.frames,
          ...bakes.get(runName(current)),
        }),
      );
    if (url.pathname === '/trial/result') {
      const got = JSON.parse(await receive(req));
      report.push({
        scenario: current.scenario,
        composition: current.composition ?? 'film',
        motion: current.motion ?? 'fast',
        scale: current.scale,
        fps: current.fps,
        frames: current.frames,
        window: [W, H],
        baked: bakes.get(runName(current))?.bake ?? null,
        ...got,
      });
      console.error(`${runName(current)}: ${got.passes.map((p) => `${p.frames.length} frames drawn`).join(', ')}`);
      return res.end('ok');
    }
    if (url.pathname === '/trial/error') throw new Error(await receive(req));
    // before the first run, the page's own files come from any project's stage server
    (current ?? projects.values().next().value).handler(req, res);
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
    name: 'Live frame trial',
    id: 'app.moga.liveframetrial',
    version: '0.1.0',
    capabilities: { webview: { hosts: ['*'] }, network: { hosts: ['*'] } },
  }),
);
fs.writeFileSync(
  path.join(app, 'App.tsx'),
  `import {mount,signal,Text,View,WebView} from 'nsh';
const state = signal('running');
function heard(e) { if (e.data === 'finished') state.set('finished'); }
mount(() => <View class="flex-1">
  <WebView class="flex-1" src="${url}" onMessage={heard}/>
  <Text>{state()}</Text>
</View>);`,
);
fs.writeFileSync(
  path.join(app, 'live.test.tsx'),
  `import {open,test} from 'nsh/test';
test('live frames', async () => {
  const app = await open('./App.tsx', {width:${W},height:${H},network:'live'});
  await app.waitFor('text:finished', {timeout:1800000});
}, 1810000);`,
);
try {
  proc = spawn('nsh', ['test', '--target', 'macos', '-j1', 'live.test.tsx'], { cwd: app, stdio: ['ignore', 2, 2] });
  const code = await new Promise((ok, fail) => {
    proc.once('error', fail);
    proc.once('close', ok);
  });
  if (failure) throw failure;
  assert.equal(code, 0);
  assert.equal(report.length, runs.length);
  console.log(JSON.stringify({ machine: { cpu: os.cpus()[0].model, memGiB: os.totalmem() / 2 ** 30, os: os.release() }, window: [W, H], report }));
} finally {
  server.closeAllConnections();
  server.close();
  for (const p of projects.values()) await p.ctx.renderer?.close?.();
}
process.exit(0);
