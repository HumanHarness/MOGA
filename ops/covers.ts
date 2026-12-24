// Covers: the pictures of a composition or asset that the Studio shows on cards (the Home's projects, the library, the
// feedback toolbar), kept as a file manager keeps thumbnails (#1675). One module decides how a cover is named, drawn,
// shrunk and let go of; every caller asks it for frames and a width and gets files back.
//
// - Named by what the frame shows. A JSON composition or an asset keys each frame by its groups, the nested
//   compositions it shows, its tokens, theme and language (core/bake-key.ts). A TSX composition, drawn by the engine,
//   keys by its source, every file it imports and the project's media and fonts. So opening a project again draws no
//   cover that has not changed, and an edit draws again only the covers of what it touched. Nothing is ever marked
//   stale: a changed frame is a new name, and the old file is let go of with the rest.
// - Drawn at the width a card asks for and kept as a WebP (`<key>@<width>.webp`): a Home card shows a 640-pixel picture
//   of about 20 KB instead of decoding a 1920×1080 PNG of 2-4 MB. The engine shrinks a TSX composition's frame on the
//   GPU before reading it back (ops/engine-session.ts); a renderer that draws only whole frames gives a PNG at the
//   composition's size, kept too (`<key>.png`) and shrunk from. A cover asked whole is that PNG.
// - Kept in out/covers/ (in OPFS on the web, as all of out/ is) within its share of the disk (ops/disk-budget.ts),
//   the ones asked for longest ago going first (ops/cache-store.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bakeFrameKeyer, fingerprint } from '../core/bake-key.ts';
import { cacheFolder } from './cache-store.ts';
import { coverBudget, noteHeld, within } from './disk-budget.ts';
import { bakedStamp } from './engine-baked.ts';
import { sourceFiles } from './engine-preview.ts';
import { pngWidth } from './png-work.ts';
import { thumbOf } from './thumb.ts';
import { drawnLang, tsxTarget } from './tsx-target.ts';
import type { Project, Target } from './project.ts';

type Still = { frame: number; t: number; file: string; noGlyph?: string; unsupportedGlyphs?: string[]; missing?: string[] };

/** The widths a cover is shrunk to: a card's picture at twice its pixels (a library tile, a Home card). Anything else
 * is the whole cover. */
export const COVER_WIDTHS = [320, 640] as const;
export type CoverWidth = (typeof COVER_WIDTHS)[number];

/** The folder a project's covers are kept in. */
export const coversDir = (outDir: string) => path.join(outDir, 'covers');
/** The covers' folder, within coverBudget and what the caches' total leaves it. */
const coverStore = (dir: string, outDir: string, projectDir: string) =>
  cacheFolder(
    dir,
    () => within(outDir, 'covers', coverBudget(projectDir)),
    '',
    (bytes) => noteHeld(outDir, 'covers', bytes),
  );

/** Frames of `tg` (on its clock of `fps`) as covers, `width` wide (a WebP) or whole (a PNG): the kept ones as they are, the others drawn by
 * `draw` (asked for at most `width` wide) into a folder of its own and published under their names. Several callers may ask for the same frames at
 * once: each publishes a whole file, the last one standing. */
export async function covers(
  project: Project,
  outDir: string,
  tg: Target,
  frames: number[],
  fps: number,
  theme: string | undefined,
  draw: (dir: string, frames: number[], width?: CoverWidth) => Promise<Still[]>,
  width?: CoverWidth,
  /** the fingerprint of the display and view it is drawn through (ops/colour-views.ts), if any */
  view?: string,
): Promise<Still[]> {
  const key = keyerOf(project, tg, theme);
  const dir = coversDir(outDir);
  const store = coverStore(dir, outDir, project.dir);
  // older covers could contain another composition's pixels after two renderers shared a scratch file (cover-v2),
  // or lack a layer adjusted before its Displace (cover-v3)
  // a view is part of the name, so a cover drawn through one is never shown for another (or for none)
  const names = frames.map((frame) => fingerprint(['cover-v3', tg.lang ?? '', key(frame), ...(view ? ['view', view] : [])]));
  const whole = (name: string) => `${name}.png`;
  const sized = (name: string) => `${name}@${width}.webp`;
  const wanted = (name: string) => (width ? sized(name) : whole(name));
  const result: Still[] = frames.map((frame, i) => ({ frame, t: frame / fps, file: store.file(wanted(names[i]!)) }));
  const missing = new Map<string, number>();
  frames.forEach((frame, i) => {
    const name = names[i]!;
    if (!store.has(wanted(name)) && !store.has(whole(name))) missing.set(name, frame);
  });
  let wrote = false;
  if (missing.size) {
    const tmp = path.join(outDir, 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const scratch = fs.mkdtempSync(path.join(tmp, 'covers-'));
    try {
      const drawn = await draw(scratch, [...missing.values()], width);
      const lacking = [...missing.keys()];
      for (const [i, s] of drawn.entries()) {
        const png = fs.readFileSync(s.file);
        // said when it is drawn; a kept cover is only its picture
        if (s.missing) for (const [n, r] of result.entries()) if (names[n] === lacking[i]) r.missing = s.missing;
        // drawn at the width asked (the engine shrinks on the GPU): kept only at it; drawn whole: kept whole too
        if (width && pngWidth(png) <= width) await store.put(sized(lacking[i]!), Buffer.from(await thumbOf(png, width)));
        else await store.put(whole(lacking[i]!), png);
      }
      wrote = true;
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  }
  if (width)
    for (const name of names)
      if (!store.has(sized(name))) {
        await store.put(sized(name), Buffer.from(await thumbOf(fs.readFileSync(store.file(whole(name))), width)));
        wrote = true;
      }
  if (wrote) await store.settle();
  return result;
}

/** Component cards share a crop across the requested frames. Key the finished crop so an edit to the component,
 * its imports, or the set of frames can never reuse different pixels. */
export async function componentCards(project: Project, outDir: string, frames: Still[], width: CoverWidth): Promise<Still[]> {
  const store = coverStore(coversDir(outDir), outDir, project.dir);
  const paths = new Map<string, string>();
  for (const { file } of frames) {
    if (paths.has(file)) continue;
    const png = fs.readFileSync(file);
    const name = `${crypto.createHash('sha256').update(png).digest('hex')}@${width}.webp`;
    if (!store.has(name)) await store.put(name, Buffer.from(await thumbOf(png, width)));
    paths.set(file, store.file(name));
  }
  await store.settle();
  return frames.map((f) => ({ ...f, file: paths.get(f.file)! }));
}

/** What a cover's frame is kept under. A JSON composition or an asset keys each frame by what it shows
 * (bakeFrameKeyer). A TSX composition (the engine draws it, ops/engine-draw.ts) has no compiled document to key from
 * here, so its frames are keyed by its source and every file it imports (moga.json included) with the project's media
 * and fonts (bakedStamp): an edit to it draws its covers again, an edit elsewhere does not. */
function keyerOf(project: Project, tg: Target, theme: string | undefined): (frame: number) => string {
  const rel = tsxTarget(project.dir, tg);
  if (!rel) {
    const c = project.compiled(tg);
    return bakeFrameKeyer(c, theme ?? c.meta.theme ?? 'light');
  }
  const { files } = sourceFiles(path.join(project.dir, rel), undefined, drawnLang(project, tg.lang));
  const source = fingerprint([
    'tsx',
    tg.lang ?? '',
    bakedStamp(project.dir),
    ...Object.keys(files)
      .sort()
      .flatMap((f) => [path.relative(project.dir, f), files[f]!]),
  ]);
  return (frame) => fingerprint([source, theme ?? '', frame]);
}
