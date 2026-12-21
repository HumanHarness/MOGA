// A source package's covers (preview/light.png and preview/dark.png) and each of its layers' own, drawn by the engine: each component of the folder
// at its defaults or with example inputs, centred in a 1080p frame, sampled every half second (a quarter in one of 3 s or less) over its own length (meta.preview.duration, as
// the Marketplace plays it); the cover is the settled frame of the component that shows the most (the most edges:
// words, outlines, shapes), drawn again in the light and the dark theme and framed on what the component draws. A
// frame is settled when the picture a tenth of a second later hardly differs: mid-motion frames (rolling digits, a
// blur) often have the most edges, yet read as a smear on a card. Needs the engine built (engine/target/release/moga-gpu: `cargo build --release` in engine/).
//   node scripts/source-covers.ts <folder> [--out dir]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { engineBinary, engineCommand } from '../ops/engine-render.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const FPS = 30;
/** How far ahead a frame is compared to tell whether it is settled (a tenth of a second). */
const AHEAD = 3;
/** The share of pixels that may change over AHEAD frames for a frame to count as settled. */
const SETTLED = 0.004;

/** The component's length as the Marketplace plays it: its meta.preview.duration, else the engine's 2 seconds. */
function lengthOf(file: string): number {
  try {
    const d = JSON.parse(/^export const meta = (\{.*\});$/m.exec(fs.readFileSync(file, 'utf8'))?.[1] ?? '{}').preview?.duration;
    return typeof d === 'number' && d > 0 ? d : 2;
  } catch {
    return 2;
  }
}

/** The component's name as a composition writes its tag: arrow-note → ArrowNote. */
const tagOf = (c: string) => c.replace(/(^|-)([a-z0-9])/g, (_, __, ch: string) => ch.toUpperCase());

// Only the temporary composition gets these inputs. A settled transition would show the untouched ground or the flash.
type Example = { at: number; props?: string; backdrop?: string };
const examples: Record<string, Example> = {
  '@moga/kinetic-type/keyword-captions': {
    at: 0.5,
    props: 'place="center" units={["Make", "words", "move"]} info={["0,0,0,0", "0,0.3,0,1", "0,0.6,1,1"]} spans={["0,6"]}',
  },
  '@moga/kinetic-type/type-writer': {
    at: 0.35,
    props: 'text="trymoga.app" keys={["0","0.08","0.14","0.21","0.3","0.36","0.43","0.5","0.58","0.64","0.72"]}',
  },
  '@moga/industrial-ui/shutter-wipe': { at: 0.3, props: 'slab="{md.sys.color.on-surface}"' },
  '@moga/industrial-ui/outline-word': { at: 0.5, props: 'line="{md.sys.color.on-surface-variant}" stroke={6}' },
  '@moga/product-ui/toast-note': { at: 0.5, props: 'width={800} height={180}' },
  '@moga/transitions/light-sweep': {
    at: 0.42,
    backdrop: '<Rect id="ground" x={960} y={540} w={1920} h={1080} fill="{md.sys.color.primary}" />',
  },
  '@moga/transitions/whip-blur': {
    at: 0.5,
    backdrop: '<Rect id="panel" x={960} y={540} w={960} h={1080} fill="{md.sys.color.primary}" />',
  },
};

export function coverSource(pack: string, component: string, seconds: number, theme: 'light' | 'dark'): string {
  const example = examples[`${pack}/${component}`];
  const tag = tagOf(component);
  return `import ${tag} from './packages/${pack}/${component}.tsx';

export default (
  <Composition id="cover" width={1920} height={1080} fps={${FPS}} duration={${seconds}} theme="${theme}" background="{md.sys.color.surface}">
    ${example?.backdrop ?? ''}
    <${tag} id="c" x={960} y={540} duration={${seconds}} ${example?.props ?? ''} />
  </Composition>
);
`;
}

function draw(dir: string, pack: string, component: string, seconds: number, theme: 'light' | 'dark', frames: number[], out: string): string[] {
  const file = path.join(dir, `cover-${component}-${theme}.tsx`);
  fs.writeFileSync(file, coverSource(pack, component, seconds, theme));
  fs.rmSync(out, { recursive: true, force: true });
  // a layer with a web page is drawn by the build that runs CEF, as an export draws it (ops/engine-render.ts)
  const pages = /<Html\b/.test(fs.readFileSync(path.join(dir, 'packages', pack, `${component}.tsx`), 'utf8'));
  const { bin, outside, env } = engineCommand(pages);
  for (const n of frames)
    execFileSync(bin, ['--source', file, ...outside, '--from', String(n), '--to', String(n), '--out', out, '--json'], {
      stdio: 'pipe',
      env,
      maxBuffer: 1 << 28,
    });
  return frames.map((n) => path.join(out, `${String(n).padStart(5, '0')}.png`));
}

/** How much a frame shows: the share of its pixels that differ from the pixel beside or below them (edges: words,
 * outlines, shapes), so a frame of detail wins over one a wipe fills with one colour. */
function shown(png: PNG): number {
  const { width: w, height: h, data } = png;
  const at = (x: number, y: number) => (y * w + x) * 4;
  let n = 0,
    all = 0;
  for (let y = 0; y < h - 2; y += 2)
    for (let x = 0; x < w - 2; x += 2) {
      const i = at(x, y),
        r = at(x + 2, y),
        d = at(x, y + 2);
      let e = 0;
      for (let k = 0; k < 3; k++) e += Math.abs(data[i + k]! - data[r + k]!) + Math.abs(data[i + k]! - data[d + k]!);
      if (e > 40) n++;
      all++;
    }
  return n / all;
}

/** The share of a frame's pixels that differ from its top-left corner's colour (the background): how much of it the
 * component covers. */
function filled(file: string): number {
  const { data } = PNG.sync.read(fs.readFileSync(file));
  let n = 0,
    all = 0;
  for (let i = 0; i < data.length; i += 16) {
    if (Math.abs(data[i]! - data[0]!) + Math.abs(data[i + 1]! - data[1]!) + Math.abs(data[i + 2]! - data[2]!) > 24) n++;
    all++;
  }
  return n / all;
}

/** The share of pixels that differ between two frames of the same size. */
function moved(a: string, b: string): number {
  const x = PNG.sync.read(fs.readFileSync(a)).data,
    y = PNG.sync.read(fs.readFileSync(b)).data;
  let n = 0,
    all = 0;
  for (let i = 0; i < x.length; i += 16) {
    if (Math.abs(x[i]! - y[i]!) + Math.abs(x[i + 1]! - y[i + 1]!) + Math.abs(x[i + 2]! - y[i + 2]!) > 24) n++;
    all++;
  }
  return n / all;
}

type Box = { x: number; y: number; w: number; h: number };

/** Where a cover looks: the part of the frame the component draws on (pixels that differ from the background, read at
 * the top-left corner), padded and widened to 16:9, at most twice as close as the whole frame. A layer drawn small or
 * off-centre (a callout's arrow, a hub of labels) otherwise fills a sliver of its card. */
function framing(png: PNG): Box {
  const { width: w, height: h, data } = png;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (Math.abs(data[i]! - data[0]!) + Math.abs(data[i + 1]! - data[1]!) + Math.abs(data[i + 2]! - data[2]!) <= 24) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  if (x1 < 0) return { x: 0, y: 0, w, h };
  const pad = 0.12;
  let bw = Math.max((x1 - x0) * (1 + 2 * pad), (y1 - y0) * (1 + 2 * pad) * (w / h), w / 2);
  bw = Math.min(bw, w);
  const bh = (bw * h) / w;
  const clamp = (v: number, size: number, all: number) => Math.round(Math.max(0, Math.min(v - size / 2, all - size)));
  return {
    x: clamp((x0 + x1) / 2, bw, w),
    y: clamp((y0 + y1) / 2, bh, h),
    w: Math.round(bw),
    h: Math.round(bh),
  };
}

function crop(png: PNG, b: Box): Uint8Array {
  const out = new PNG({ width: b.w, height: b.h });
  PNG.bitblt(png, out, b.x, b.y, b.w, b.h, 0, 0);
  return new Uint8Array(PNG.sync.write(out));
}

/** The covers of the components in `folder` (each <name>.tsx at its top), as PNG bytes by theme file name: the package's
 * (`pack`, the frame of the component that shows the most) and each component's own (`layers`: its settled frame
 * that shows the most), which the Marketplace shows on that layer's card. */
export function layerCovers(
  folder: string,
  components: string[],
  pack = path.dirname(path.resolve(folder)) === path.join(REPO, 'engine/library') ? `@moga/${path.basename(folder)}` : '@local/pack',
): {
  pack: Record<string, Uint8Array>;
  layers: Record<string, Record<string, Uint8Array>>;
} {
  const bin = engineBinary();
  if (!fs.existsSync(bin)) throw new Error(`${path.relative(REPO, bin)} is not built: run cargo build --release in engine/ first`);
  using temp = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'moga-covers-'));
  const dir = temp.path;
  // kept where a project keeps the package (packages/<name>/), since a page's src is a path from the project's folder
  fs.cpSync(folder, path.join(dir, 'packages', pack), { recursive: true });
  const best = new Map<string, { score: number; frame: number; seconds: number }>();
  for (const c of components) {
    const seconds = lengthOf(path.join(folder, `${c}.tsx`));
    const last = Math.round(seconds * FPS) - 1;
    const example = examples[`${pack}/${c}`];
    if (example) {
      best.set(c, { score: 0, frame: Math.round(example.at * last), seconds });
      continue;
    }
    // every half second, or every quarter in a short one (a transition's whole move is a second or two)
    const step = seconds <= 3 ? FPS / 4 : FPS / 2;
    const frames = Array.from({ length: Math.max(1, Math.floor((seconds * FPS) / step) - 1) }, (_, i) =>
      Math.max(0, Math.min(Math.round((i + 1) * step), last - AHEAD)),
    );
    const files = draw(dir, pack, c, seconds, 'light', frames, path.join(dir, `scan-${c}`));
    const later = draw(
      dir,
      pack,
      c,
      seconds,
      'light',
      frames.map((n) => n + AHEAD),
      path.join(dir, `later-${c}`),
    );
    const seen = files.map((f, i) => ({
      frame: frames[i]!,
      score: shown(PNG.sync.read(fs.readFileSync(f))),
      moved: moved(f, later[i]!),
      filled: filled(f),
    }));
    // the settled frame that shows the most, if it shows at least half what the busiest frame does; else the busiest
    // (a transition is still only while it shows nothing or one colour, and reads from the middle of its move). Soft
    // shapes and motion-blurred edges have no sharp edges at all: then the frame nearest half covered.
    const most = Math.max(...seen.map((s) => s.score));
    const settled = seen.filter((s) => s.moved <= SETTLED && s.score >= most / 2);
    const pick =
      most < 0.005
        ? seen.reduce((a, b) => (Math.min(b.filled, 1 - b.filled) > Math.min(a.filled, 1 - a.filled) ? b : a))
        : (settled.length ? settled : seen).reduce((a, b) => (b.score > a.score ? b : a));
    best.set(c, { score: pick.score, frame: pick.frame, seconds });
  }
  const layers: Record<string, Record<string, Uint8Array>> = {};
  for (const c of components) {
    const at = best.get(c)!;
    const files = (['light', 'dark'] as const).map((theme) => draw(dir, pack, c, at.seconds, theme, [at.frame], path.join(dir, `cover-${c}-${theme}`))[0]!);
    const pngs = files.map((f) => PNG.sync.read(fs.readFileSync(f)));
    if (examples[`${pack}/${c}`]) at.score = shown(pngs[0]!);
    const box = framing(pngs[0]!);
    layers[c] = {
      'light.png': crop(pngs[0]!, box),
      'dark.png': crop(pngs[1]!, box),
    };
  }
  const top = [...best.entries()].sort((a, b) => b[1].score - a[1].score)[0]?.[0] ?? components[0]!;
  return { pack: layers[top] ?? {}, layers };
}

/** The package's covers alone (layerCovers' pack). */
export const sourceCovers = (folder: string, components: string[], name?: string) => layerCovers(folder, components, name).pack;

if (import.meta.filename === process.argv[1]) {
  const folder = path.resolve(process.argv[2] ?? '');
  const at = process.argv.indexOf('--out');
  const outDir = at > 0 ? path.resolve(process.argv[at + 1]!) : path.join(REPO, 'out/covers', path.basename(folder));
  const components = fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.slice(0, -4))
    .sort();
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, b] of Object.entries(sourceCovers(folder, components))) fs.writeFileSync(path.join(outDir, name), b);
  console.log(`covers of ${path.basename(folder)} in ${path.relative(REPO, outDir)}`);
}
