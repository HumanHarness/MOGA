// Frame times of one composition, three ways, on a copy of the project (loading a project may rewrite its files):
//   preview   Chrome's stage page, as the Studio plays it: each frame's renderFrameIndex (the runtime's work, ms), and
//             the composition played one frame a requestAnimationFrame, as fast as the page can (drawn fps, worst gap)
//   export    `moga render` to an MP4 (H.264), with 1 worker and with the default 3: ms a frame, encode included
//   native    the display list (core, ms a frame), mogapaint on the GPU (scene, render and readback, ms a frame), and
//             the two piped into ffmpeg as an MP4 with the same encoder settings as moga's final render
// HEADED=1 opens a window for the preview (a real display and vsync); BROWSER=webkit plays it in WebKit (as WKWebView). Prints one JSON line.  Usage: node perf.ts <project> <composition> [--frames N] [--skip preview,export,native]
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { Project } from '../../../ops/project.ts';
import { createStageHandler, listen } from '../../../ops/stage-server.ts';
import { frameAt, loadNatives } from './display-list.ts';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(HERE, '../../..');
const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const [src, comp] = args;
const skip = new Set((opt('--skip') ?? '').split(','));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-'));
const dir = path.join(work, 'p');
fs.cpSync(path.resolve(src!), dir, { recursive: true });
fs.rmSync(path.join(dir, 'out'), { recursive: true, force: true });

await loadNatives(dir);
// what the native painter does not draw yet is taken out of the copy, so all three draw the same picture
{
  const c0 = new Project(dir).compiled({ composition: comp! });
  const by: Record<string, Set<string>> = {};
  for (let f = 0; f < c0.frames; f += 5) for (const x of frameAt(c0, f).skipped) (by[x.in || comp!] ??= new Set()).add(x.id);
  const cd = path.join(dir, 'compositions');
  for (const file of fs.readdirSync(cd).filter((f) => f.endsWith('.json'))) {
    const ids = by[file.slice(0, -5)];
    if (!ids) continue;
    const d = JSON.parse(fs.readFileSync(path.join(cd, file), 'utf8'));
    const strip = (ls: any[] | undefined): any[] | undefined => ls?.filter((l) => !ids.has(l.id)).map((l) => ({ ...l, elements: strip(l.elements) }));
    if (d.elements) d.elements = strip(d.elements);
    if (d.layers) d.layers = strip(d.layers);
    for (const sc of d.scenes ?? []) sc.layers = strip(sc.layers);
    fs.writeFileSync(path.join(cd, file), JSON.stringify(d));
  }
  var stripped = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.size]));
}
const project = new Project(dir);
const c = project.compiled({ composition: comp! });
const total = c.frames;
const N = Math.min(total, Number(opt('--frames')) || total);
const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (k: number) => +s[Math.min(s.length - 1, Math.floor(k * s.length))]!.toFixed(2);
  return {
    mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2),
    p50: q(0.5),
    p95: q(0.95),
    max: q(1),
  };
};
const out: Record<string, unknown> = {
  composition: comp,
  stripped,
  size: `${c.meta.width}x${c.meta.height}`,
  fps: c.meta.fps,
  frames: N,
};

if (!skip.has('native')) {
  // the display list: every frame once to warm up, then timed
  const lists: string[] = [];
  // (the point tables the warm-up made go out with the first timed frame)
  let defs: Record<string, number[]> = {};
  for (let f = 0; f < Math.min(N, 10); f++) Object.assign(defs, frameAt(c, f).defs);
  const dl: number[] = [];
  let ops = 0;
  for (let f = 0; f < N; f++) {
    const t0 = performance.now();
    const fr = frameAt(c, f);
    if (f === 0) fr.defs = { ...defs, ...fr.defs };
    const s = JSON.stringify(fr);
    dl.push(performance.now() - t0);
    ops += fr.ops.length;
    lists.push(s);
  }
  const listFile = path.join(work, 'frames.ndjson');
  fs.writeFileSync(listFile, lists.join('\n') + '\n');
  const paint = path.join(HERE, '../vello/target/release/mogapaint');
  const raw = spawnSync('sh', ['-c', `"${paint}" "${work}/n" --raw < "${listFile}" > /dev/null`], { encoding: 'utf8' });
  const lines = raw.stderr.trim().split('\n');
  const timing = JSON.parse(lines.pop()!);
  // with MOGAPAINT_PROFILE set, the line before is its stages, averaged per frame
  const profile = process.env.MOGAPAINT_PROFILE && lines.length ? JSON.parse(lines.pop()!) : undefined;
  // export: list → paint → encode, as one pipe, wall clock
  const mp4 = path.join(work, 'native.mp4');
  const t0 = performance.now();
  const enc = spawnSync(
    'sh',
    [
      '-c',
      `"${paint}" "${work}/n" --raw < "${listFile}" 2>/dev/null | ffmpeg -v error -y -f rawvideo -pix_fmt rgba -s ${c.meta.width}x${c.meta.height} -r ${c.meta.fps} -i - -c:v libx264 -preset veryfast -crf 18 -g ${c.meta.fps * 2} -pix_fmt yuv420p "${mp4}"`,
    ],
    { encoding: 'utf8' },
  );
  const encMs = performance.now() - t0;
  out.native = {
    adapter: timing.adapter,
    opsPerFrame: Math.round(ops / N),
    displayListMs: stats(dl),
    // mogapaint's own figures are per frame: scene build, GPU render and readback until the pixels are on the CPU
    frameMs: timing.paintMs,
    wallMs: timing.wallMs,
    ...(profile ? { profile } : {}),
    exportMsPerFrame: enc.status === 0 ? +((encMs + dl.reduce((a, b) => a + b, 0)) / N).toFixed(2) : `failed: ${enc.stderr}`,
  };
}

if (!skip.has('preview')) {
  const server = await listen(createStageHandler(project));
  const port = (server.address() as { port: number }).port;
  const browser = await (process.env.BROWSER === 'webkit' ? webkit : chromium).launch({
    headless: !process.env.HEADED,
    args: process.env.CHROME_ARGS?.split(' ') ?? [],
  });
  const page = await browser.newPage({
    viewport: { width: c.meta.width, height: c.meta.height },
  });
  await page.goto(`http://127.0.0.1:${port}/runtime/stage.html?composition=${encodeURIComponent(comp!)}`);
  await page.waitForFunction(() => !!(window as any).MOGA && (window as any).ready, null, { timeout: 120_000 });
  await page.evaluate(() => (window as any).ready);
  const r = await page.evaluate(async (n) => {
    const w = window as any;
    const raf = () => new Promise<number>((r) => requestAnimationFrame(r));
    for (let f = 0; f < Math.min(n, 10); f++) await w.renderFrameIndex(f);
    // each frame's runtime work: renderFrameIndex, and the style and layout it leaves (read back by a layout query)
    const js: number[] = [];
    for (let f = 0; f < n; f++) {
      const t0 = performance.now();
      await w.renderFrameIndex(f);
      void document.body.offsetHeight;
      js.push(performance.now() - t0);
    }
    // played: the next frame every requestAnimationFrame, the gaps between drawn frames
    await raf();
    const gaps: number[] = [];
    let last = await raf();
    for (let f = 0; f < n; f++) {
      await w.renderFrameIndex(f);
      const now = await raf();
      gaps.push(now - last);
      last = now;
    }
    return { js, gaps };
  }, N);
  const g = stats(r.gaps);
  out.preview = {
    browser: browser.browserType().name() + ' ' + browser.version(),
    gpu: await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      const d = gl?.getExtension('WEBGL_debug_renderer_info');
      return d ? gl!.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'none';
    }),
    renderFrameMs: stats(r.js),
    playFrameGapMs: g,
    playFps: +(1000 / g.mean).toFixed(1),
  };
  await browser.close();
  server.close();
}

if (!skip.has('export')) {
  const ex: Record<string, number | string> = {};
  for (const workers of [1, 3]) {
    fs.rmSync(path.join(dir, 'out'), { recursive: true, force: true });
    const t0 = performance.now();
    try {
      execFileSync(
        process.execPath,
        [
          path.join(REPO, 'cli/moga.ts'),
          'render',
          '--project',
          dir,
          '--composition',
          comp!,
          '--to',
          String(N / c.meta.fps),
          '--workers',
          String(workers),
          '--out',
          path.join(work, `chrome-${workers}.mp4`),
          '--json',
        ],
        { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      ex[`workers${workers}MsPerFrame`] = +((performance.now() - t0) / N).toFixed(2);
    } catch (e) {
      ex[`workers${workers}`] = `failed: ${String((e as { stderr?: Buffer }).stderr ?? e).slice(0, 300)}`;
    }
  }
  out.export = ex;
}

console.log(JSON.stringify(out));
if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true });
else console.error(work);
