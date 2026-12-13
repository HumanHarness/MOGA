// The disk the sample's promo film (examples/sample, moga-promo) takes baked as frame preview bakes it today, second by
// second: heavy node bench/live-or-bake/promo-disk.mjs [--motion fast|full] [--seconds 44,45,...] > out.json
// Each second is baked on its own (bake { seconds: [s] }, frame preview on, scale 1, the film's light theme, a 64 GiB
// budget so nothing is pruned while measuring), timed, and its lossless frames' bytes added up (a file two seconds
// share counts once). report.mjs sums the bytes of the seconds the live stage found heavy against all of them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeProject, round } from './projects.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const MOTION = opt('--motion', 'fast');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-promo-disk-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
delete process.env.MOGA_FRAME_PREVIEW;
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { stopCapture } = await import('../../ops/capture-mac.ts');
try {
  const dir = path.join(tmp, 'sample');
  makeProject(dir, 'moga-promo');
  const ctx = createContext(dir);
  const c = ctx.project.compiled({ composition: 'moga-promo' });
  const fps = c.meta.fps;
  const all = Array.from({ length: Math.ceil(c.frames / fps) }, (_, s) => s);
  const seconds = opt('--seconds', '') ? opt('--seconds').split(',').map(Number) : all;
  const look = { composition: 'moga-promo', theme: 'light', scale: 1, previewScale: 1, motion: MOTION, keep: 64, framePreview: true };
  const framesDir = path.join(ctx.outDir, 'baked', 'frames');
  const seen = new Set();
  const rows = [];
  for (const s of seconds) {
    const t = performance.now();
    const r = await registry.run('bake', { ...look, seconds: [s] }, ctx);
    const ms = performance.now() - t;
    const st = await registry.run('bake_status', look, ctx);
    const part = st.frameParts.find((p) => p.second === s);
    const ids = [...new Set((part?.files ?? []).filter(Boolean))].filter((id) => !seen.has(id));
    ids.forEach((id) => seen.add(id));
    const bytes = ids.reduce((n, id) => n + fs.statSync(path.join(framesDir, id + '.rgba.z')).size, 0);
    rows.push({ s, ms: Math.round(ms), drawn: r.drawn, frames: part?.files.filter(Boolean).length ?? 0, bytes });
    if (s % 10 === 0) console.error(`second ${s}: ${round(ms / 1000, 1)} s, ${(bytes / 2 ** 20).toFixed(1)} MiB`);
  }
  await ctx.renderer?.close?.();
  console.log(
    JSON.stringify({
      machine: { cpu: os.cpus()[0].model, memGiB: os.totalmem() / 2 ** 30, os: os.release() },
      composition: 'moga-promo',
      fps,
      frames: c.frames,
      motion: MOTION,
      seconds: rows,
      bytes: rows.reduce((n, r) => n + r.bytes, 0),
    }),
  );
} finally {
  stopCapture();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
