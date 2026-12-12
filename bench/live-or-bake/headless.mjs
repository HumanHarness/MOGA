// Measurement A, off screen, on the same five runs as live.mjs:
//   heavy node bench/live-or-bake/headless.mjs [--runs 4k-three-clips@0.5,...] [--no-bake]
// writes headless-<run>.json beside this file, one per run, as each run ends.
// - profile: the MCP operation (ops/registry/profile.ts) over each second on its own (from s to s + 1, every frame of
//   it), so its screenMs (headless Chromium: renderFrameIndex and two animation frames) can be set against the Studio's
//   per second. profile has no bake scale: both 4K runs share one profile of the composition at its size.
// - trial: the bake helper (moga-capture, ops/capture-mac.ts) asked for the first, middle and last frame of each second
//   with one view, as a bake would ask before baking it ("试画 3 帧"); each frame timed from the one before it (the
//   first from the request). Then the whole second, every frame timed the same way, then the 3 frames again (warm).
// - disk: the whole film baked with frame preview on at the run's scale (ops/registry/bake.ts, 16 GiB budget, fast
//   motion), and the bytes of each second's lossless frames, so the disk of "bake only the heavy seconds" can be added
//   up from the live classes (report.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RUNS, runName, makeProject, quantile, round } from './projects.mjs';

const args = process.argv.slice(2);
const only = (args.includes('--runs') ? args[args.indexOf('--runs') + 1] : '').split(',').filter(Boolean);
const runs = RUNS.filter((r) => !only.length || only.includes(runName(r)));
const BAKE = !args.includes('--no-bake');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-live-or-bake-headless-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
delete process.env.MOGA_FRAME_PREVIEW;
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { capture, stopCapture } = await import('../../ops/capture-mac.ts');
const { bakeSize } = await import('../../core/bake-scale.ts');

const stats = (xs) => ({ p50: round(quantile(xs, 0.5)), p95: round(quantile(xs, 0.95)), max: round(Math.max(...xs)) });

/** Asks moga-capture for `frames` with one view; ms of each, from the frame before (the first from the request). */
async function timed(cap, url, W, H, fit, frames) {
  const out = [];
  let t = performance.now();
  await cap.frames(url, W, H, fit, frames, 1, (n, w, h) => {
    if (w !== W || h !== H) throw new Error(`frame ${n} came back ${w}×${h}`);
    const now = performance.now();
    out.push({ n, ms: round(now - t) });
    t = now;
  });
  return out;
}

/** profile's screenMs (ops/registry/profile.ts), taken as it takes it, for compositions profile cannot run on. */
async function profileReplica(ctx, from, to) {
  const page = await ctx.renderer.page({ composition: 'film' });
  const ms = [];
  try {
    await page.evaluate((f) => window.renderFrameIndex(f), from);
    for (let f = from; f < to; f++)
      ms.push(
        await page.evaluate(async (f) => {
          const t0 = performance.now();
          await window.renderFrameIndex(f);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return performance.now() - t0;
        }, f),
      );
  } finally {
    await ctx.renderer.release(page);
  }
  const s = [...ms].sort((a, b) => a - b);
  const p = (q) => round(s[Math.min(s.length - 1, Math.floor(s.length * q))]);
  return { median: p(0.5), p95: p(0.95) };
}

const report = [];
const profiles = new Map();
try {
  const cap = capture();
  if (!cap) throw new Error('moga-capture unavailable');
  for (const run of runs) {
    const dir = path.join(tmp, runName(run));
    makeProject(dir, run.scenario);
    const ctx = createContext(dir);
    try {
      const c = ctx.project.compiled({ composition: 'film' });
      const fps = c.meta.fps;
      const seconds = Math.ceil(c.frames / fps);
      const row = { scenario: run.scenario, scale: run.scale, fps, frames: c.frames, seconds: [] };

      // profile, once per composition
      if (!profiles.has(run.scenario)) {
        const per = [];
        for (let s = 0; s < seconds; s++) {
          const from = s,
            to = Math.min(s + 1, c.frames / fps);
          try {
            const p = await registry.run('profile', { composition: 'film', from, to, frames: fps }, ctx);
            per.push({ s, screenMs: p.frame.screenMs, captureMs: p.frame.captureMs, top: p.elements.slice(0, 3).map((e) => [e.element, e.ms, e.drawMs ?? 0]) });
          } catch (e) {
            if (!/Maximum call stack/.test(String(e?.message))) throw e;
            per.push({ s, replica: true, screenMs: await profileReplica(ctx, s * fps, Math.min(c.frames, (s + 1) * fps)) });
          }
        }
        profiles.set(run.scenario, per);
        console.error(`${run.scenario}: profiled ${seconds} s`);
      }

      // trial and whole seconds through moga-capture
      const { width: W, height: H } = bakeSize(c.meta.width, c.meta.height, run.scale);
      const url = `${await ctx.renderer.stage()}/runtime/stage.html?composition=film&theme=dark&motion=fast`;
      await timed(cap, url, W, H, run.scale !== 1, [0]); // loads the page, fonts and clips' first stills
      for (let s = 0; s < seconds; s++) {
        const from = s * fps,
          to = Math.min(c.frames, from + fps);
        const three = [from, from + Math.floor((to - from) / 2), to - 1];
        const trial = await timed(cap, url, W, H, run.scale !== 1, three);
        const whole = await timed(
          cap,
          url,
          W,
          H,
          run.scale !== 1,
          Array.from({ length: to - from }, (_, k) => from + k),
        );
        const again = await timed(cap, url, W, H, run.scale !== 1, three);
        const ms = whole.map((f) => f.ms);
        row.seconds.push({ s, trialMs: trial.map((f) => f.ms), warmTrialMs: again.map((f) => f.ms), capture: stats(ms), captureMs: ms });
      }
      console.error(`${runName(run)}: trial and capture timed`);

      // disk: every second baked as frame preview bakes it now
      if (BAKE) {
        const t = performance.now();
        const look = { composition: 'film', scale: run.scale, previewScale: 1, motion: 'fast', keep: 16, framePreview: true };
        const baked = await registry.run('bake', look, ctx);
        const st = await registry.run('bake_status', look, ctx);
        const framesDir = path.join(ctx.outDir, 'baked', 'frames');
        const size = (id) => {
          try {
            return fs.statSync(path.join(framesDir, id + '.rgba.z')).size;
          } catch {
            return 0;
          }
        };
        const seen = new Set();
        let total = 0;
        for (const part of st.frameParts ?? baked.frameParts ?? []) {
          const ids = part.files.filter(Boolean);
          const own = [...new Set(ids)].filter((id) => !seen.has(id));
          own.forEach((id) => seen.add(id));
          const bytes = own.reduce((n, id) => n + size(id), 0);
          total += bytes;
          const sec = row.seconds.find((x) => x.s === part.second);
          if (sec) Object.assign(sec, { bakedFrames: ids.length, bakedBytes: bytes });
        }
        row.bake = { ms: Math.round(performance.now() - t), drawn: baked.drawn, encodes: baked.encodes, files: seen.size, bytes: total };
        console.error(`${runName(run)}: baked ${seen.size} frames, ${(total / 2 ** 20).toFixed(1)} MiB`);
      }
      row.profile = profiles.get(run.scenario);
      report.push(row);
      fs.writeFileSync(
        path.join(import.meta.dirname, `headless-${runName(run)}.json`),
        JSON.stringify({ machine: { cpu: os.cpus()[0].model, memGiB: os.totalmem() / 2 ** 30, os: os.release() }, ...row }) + '\n',
      );
    } finally {
      await ctx.renderer?.close?.();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
} finally {
  stopCapture();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
