// Bake heavy stretches of a composition (runtime/baked.ts): each from–to (seconds) is rendered frame-exact through the
// render's own frame cache (scale 1; JPEG quality 97, the least that keeps every frame of the sample's depth of field
// within 45 dB PSNR of the page, where the export's 95 drops to 35 dB on its smooth blurs) and each frame is kept as
// baked/frames/<key>.jpg, keyed by what it shows (core/bake-key.ts). baked/index.json
// lists the stretches and the frames there are. Run it again after an edit: only the frames whose key changed are
// rendered, and pictures no stretch shows any more are deleted.
//   node scripts/bake-heavy.ts <project dir> <composition> <from>-<to> [<from>-<to> ...] [--theme light|dark]
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { bakeFrameKeyer } from '../core/bake-key.ts';

const args = process.argv.slice(2);
const themeAt = args.indexOf('--theme');
const theme = themeAt >= 0 ? (args.splice(themeAt, 2)[1] as 'light' | 'dark') : undefined;
const [dir, composition, ...spans] = args;
if (!dir || !composition || !spans.length) throw new Error('usage: bake-heavy.ts <project dir> <composition> <from>-<to> ...');
const root = path.resolve(dir);
const ctx = createContext(root);
const c = ctx.project.compiled({ composition });
const th = theme ?? c.meta.theme ?? 'light';
const key = bakeFrameKeyer(c, th);
const fps = c.meta.fps;
const bakedDir = path.join(root, 'baked');
const framesDir = path.join(bakedDir, 'frames');
const indexFile = path.join(bakedDir, 'index.json');
fs.mkdirSync(framesDir, { recursive: true });
type Stretch = { composition: string; theme: string; from: number; to: number };
const old = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : null;
let stretches: Stretch[] = old?.version === 2 ? old.stretches : [];

const t0 = Date.now();
let rendered = 0,
  kept = 0;
try {
  for (const span of spans) {
    const [a, b] = span.split('-').map((s) => Math.round(Number(s) * fps));
    if (!(b! > a!)) throw new Error(`not a stretch: ${span}`);
    const from = a!,
      to = Math.min(b!, c.frames);
    const files: string[] = [];
    const r = await ctx.renderer.run(
      ctx.renderer.renderToCache(
        { composition },
        {
          range: { fromFrame: from, toFrame: to, from: from / fps, to: to / fps, frames: to - from },
          theme,
          scale: 1,
          quality: 97,
          workers: 2,
          onFile: (k, f) => (files[k] = f),
          onFrame: (done, all) => process.stdout.write(`\r${composition} ${from}–${to}: ${done}/${all}`),
        },
      ),
    );
    process.stdout.write('\n');
    rendered += r.rendered;
    for (let n = from; n < to; n++) {
      const out = path.join(framesDir, key(n) + '.jpg');
      if (fs.existsSync(out)) kept++;
      else fs.copyFileSync(files[n - from] ?? r.files[n - from]!, out);
    }
    stretches = stretches.filter((s) => !(s.composition === composition && s.theme === th && s.from < to && s.to > from));
    stretches.push({ composition, theme: th, from, to });
  }
} finally {
  await ctx.renderer.close();
}

// the frames every stretch shows now, each composition keyed as it is now; any other picture is left over from an edit
const keyers = new Map<string, (n: number) => string>();
const frames = new Set<string>();
for (const s of stretches) {
  const id = `${s.composition}\0${s.theme}`;
  if (!keyers.has(id)) {
    try {
      keyers.set(id, bakeFrameKeyer(ctx.project.compiled({ composition: s.composition }), s.theme));
    } catch {
      continue; // a composition since deleted bakes nothing
    }
  }
  for (let n = s.from; n < s.to; n++) {
    const k = keyers.get(id)!(n);
    if (fs.existsSync(path.join(framesDir, k + '.jpg'))) frames.add(k);
  }
}
let removed = 0;
for (const f of fs.readdirSync(framesDir))
  if (!frames.has(f.replace(/\.jpg$/, ''))) {
    fs.rmSync(path.join(framesDir, f));
    removed++;
  }
for (const f of fs.readdirSync(bakedDir)) if (f.endsWith('.mp4')) fs.rmSync(path.join(bakedDir, f));
fs.writeFileSync(indexFile, JSON.stringify({ version: 2, stretches, frames: [...frames].sort() }, null, 2) + '\n');
const bytes = [...frames].reduce((s, k) => s + fs.statSync(path.join(framesDir, k + '.jpg')).size, 0);
console.log(
  `baked ${frames.size} frames (${(bytes / 1048576).toFixed(1)} MB): ${rendered} rendered, ${kept} kept, ${removed} removed, ${((Date.now() - t0) / 1000).toFixed(0)} s`,
);
