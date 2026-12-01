// Looks at the pictures studio/test/native.test.tsx took of the real desktop app and fails on what a person would see
// is broken: a blank picture, or a preview that draws nothing (one flat colour where the composition should be).
//   node scripts/native-check.ts [dir]   (default out/studio-native)
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = path.resolve(process.argv[2] || path.join(REPO, 'out/studio-native'));
if (!fs.existsSync(dir)) {
  console.error(`no pictures in ${dir}: run the native tests first (pnpm studio:native)`);
  process.exit(2);
}

/** How many distinct colours (quantised) a region has: a blank region has one or two. */
function variety(png: PNG, x0: number, y0: number, w: number, h: number) {
  const seen = new Set<number>();
  for (let y = y0; y < y0 + h; y += 3)
    for (let x = x0; x < x0 + w; x += 3) {
      const i = (png.width * y + x) << 2;
      seen.add(((png.data[i] >> 4) << 8) | ((png.data[i + 1] >> 4) << 4) | (png.data[i + 2] >> 4));
    }
  return seen.size;
}

let failed = 0;
const report = (ok: boolean, what: string) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failed++;
};
for (const f of fs
  .readdirSync(dir)
  .filter((x) => x.endsWith('.png'))
  .sort()) {
  const png = PNG.sync.read(fs.readFileSync(path.join(dir, f)));
  const all = variety(png, 0, 0, png.width, png.height);
  report(all > 8, `${f}: the window draws (${all} colours)`);
  if (f.startsWith('stage-')) {
    // the preview sits right of the side panel and above the timeline: its middle, in the picture's own scale
    const s = png.width / 1440;
    const v = variety(png, Math.round(700 * s), Math.round(120 * s), Math.round(560 * s), Math.round(280 * s));
    report(v > 4, `${f}: the preview shows the composition (${v} colours in its middle)`);
  }
}
if (failed) process.exitCode = 1;
