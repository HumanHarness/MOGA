// A source package's covers (preview/light.png and preview/dark.png) and each of its layers' own, drawn by the engine: each component of the folder
// at its defaults, centred in a 1080p frame, sampled every half second over four seconds; the cover is the frame of the
// component that shows the most (the most edges: words, outlines, shapes), drawn again in the light and the dark
// theme. Needs the engine built (engine/target/release/moga-gpu: `cargo build --release` in engine/).
//   node scripts/source-covers.ts <folder> [--out dir]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';

const REPO = path.resolve(import.meta.dirname, '..');
const BIN = path.join(REPO, 'engine/target/release/moga-gpu');
const FPS = 30;
const SECONDS = 4;

/** The component's name as a composition writes its tag: arrow-note → ArrowNote. */
const tagOf = (c: string) => c.replace(/(^|-)([a-z0-9])/g, (_, __, ch: string) => ch.toUpperCase());

function draw(dir: string, component: string, theme: 'light' | 'dark', frames: number[], out: string): string[] {
  const file = path.join(dir, `cover-${component}-${theme}.tsx`);
  fs.writeFileSync(
    file,
    `import ${tagOf(component)} from './pack/${component}.tsx';\n\nexport default (\n  <Composition id="cover" width={1920} height={1080} fps={${FPS}} duration={${SECONDS}} theme="${theme}" background="{md.sys.color.surface}">\n    <${tagOf(component)} id="c" x={960} y={540} duration={${SECONDS}} />\n  </Composition>\n);\n`,
  );
  fs.rmSync(out, { recursive: true, force: true });
  for (const n of frames)
    execFileSync(BIN, ['--source', file, '--from', String(n), '--to', String(n), '--out', out, '--json'], { stdio: 'pipe', maxBuffer: 1 << 28 });
  return frames.map((n) => path.join(out, `${String(n).padStart(5, '0')}.png`));
}

/** How much a frame shows: the share of its pixels that differ from the pixel beside or below them (edges: words,
 * outlines, shapes), so a frame of detail wins over one a wipe fills with one colour. */
function shown(file: string): number {
  const png = PNG.sync.read(fs.readFileSync(file));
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

/** The covers of the components in `folder` (each <name>.tsx at its top), as PNG bytes by theme file name: the package's
 * (`pack`, the frame of the component that shows the most) and each component's own (`layers`: its frame that shows
 * the most), which the Marketplace shows on that layer's card. */
export function layerCovers(folder: string, components: string[]): { pack: Record<string, Uint8Array>; layers: Record<string, Record<string, Uint8Array>> } {
  if (!fs.existsSync(BIN)) throw new Error(`${path.relative(REPO, BIN)} is not built: run cargo build --release in engine/ first`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-covers-'));
  fs.cpSync(folder, path.join(dir, 'pack'), { recursive: true });
  const frames = Array.from({ length: SECONDS * 2 - 1 }, (_, i) => (i + 1) * (FPS / 2));
  const best = new Map<string, { score: number; frame: number }>();
  for (const c of components) {
    const files = draw(dir, c, 'light', frames, path.join(dir, `scan-${c}`));
    files.forEach((f, i) => {
      const score = shown(f);
      if (score > (best.get(c)?.score ?? -1)) best.set(c, { score, frame: frames[i]! });
    });
  }
  const layers: Record<string, Record<string, Uint8Array>> = {};
  for (const c of components) {
    const at = best.get(c) ?? { score: 0, frame: frames[0]! };
    layers[c] = {};
    for (const theme of ['light', 'dark'] as const) {
      const [file] = draw(dir, c, theme, [at.frame], path.join(dir, `cover-${c}-${theme}`));
      layers[c][`${theme}.png`] = new Uint8Array(fs.readFileSync(file!));
    }
  }
  const top = [...best.entries()].sort((a, b) => b[1].score - a[1].score)[0]?.[0] ?? components[0]!;
  fs.rmSync(dir, { recursive: true, force: true });
  return { pack: layers[top] ?? {}, layers };
}

/** The package's covers alone (layerCovers' pack). */
export const sourceCovers = (folder: string, components: string[]) => layerCovers(folder, components).pack;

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
