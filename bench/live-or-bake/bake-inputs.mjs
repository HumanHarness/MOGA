// Inputs for a reader outside the stage (the engine's moga-baked bin): whole films baked as frame preview bakes them,
// kept on disk, with each film's frame files listed in frame order.
//   heavy node bench/live-or-bake/bake-inputs.mjs [--runs 4k-three-clips@0.5,4k-three-clips@1] [--out out/bench/live-or-bake/baked-inputs]
// For each run, in <out>/<run>/:
//   project/            the project, its bake in project/out/baked/frames/<key>.rgba.z
//   frames.txt          one absolute path per line, frame 0 first (a frame that repeats an earlier one names its file again)
//   film.txt            "width height fps frames", one line
//   film.json           the same, with the run, the bake's look and how long it took
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RUNS, runName, makeProject } from './projects.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const only = opt('--runs', '4k-three-clips@0.5,4k-three-clips@1').split(',');
const OUT = path.resolve(opt('--out', 'out/bench/live-or-bake/baked-inputs'));
const runs = RUNS.filter((r) => only.includes(runName(r)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-inputs-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { stopCapture } = await import('../../ops/capture-mac.ts');
try {
  for (const r of runs) {
    const dir = path.join(OUT, runName(r));
    fs.rmSync(dir, { recursive: true, force: true });
    const project = path.join(dir, 'project');
    makeProject(project, r.scenario);
    const ctx = createContext(project);
    const look = { composition: 'film', theme: 'dark', scale: r.scale, previewScale: 1, motion: 'fast', keep: 64, framePreview: true };
    const t = performance.now();
    await registry.run('bake', look, ctx);
    const st = await registry.run('bake_status', look, ctx);
    const ms = Math.round(performance.now() - t);
    const parts = [...st.frameParts].sort((a, b) => a.second - b.second);
    const framesDir = path.join(ctx.outDir, 'baked', 'frames');
    const files = parts.flatMap((p) =>
      p.files.map((id, i) => {
        if (!id) throw new Error(`second ${p.second} frame ${i} not baked`);
        return path.join(framesDir, id + '.rgba.z');
      }),
    );
    for (const f of files) if (!fs.existsSync(f)) throw new Error('missing ' + f);
    const { width, height, fps } = parts[0];
    fs.writeFileSync(path.join(dir, 'frames.txt'), files.join('\n') + '\n');
    fs.writeFileSync(path.join(dir, 'film.txt'), `${width} ${height} ${fps} ${files.length}\n`);
    const bytes = [...new Set(files)].reduce((n, f) => n + fs.statSync(f).size, 0);
    fs.writeFileSync(
      path.join(dir, 'film.json'),
      JSON.stringify({ run: runName(r), width, height, fps, frames: files.length, files: new Set(files).size, bytes, look, bakeMs: ms }, null, 1) + '\n',
    );
    console.error(`${runName(r)}: ${files.length} frames ${width}x${height}@${fps}, ${(bytes / 2 ** 20).toFixed(0)} MiB, ${Math.round(ms / 1000)} s`);
    await ctx.renderer?.close?.();
  }
} finally {
  stopCapture();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
