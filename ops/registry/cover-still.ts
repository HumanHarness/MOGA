// A library cover (studio/features/library-cover.tsx): frames of a composition or asset, kept as a file manager keeps
// thumbnails, by what each frame shows (core/bake-key.ts: its groups there, the nested compositions it shows, its
// tokens, theme and language), so opening a project again draws no cover that has not changed, and an edit draws again
// only the covers of what it touched. A picture replaced under the same name keeps its old cover until the frame changes.
import fs from 'node:fs';
import path from 'node:path';
import { bakeFrameKeyer, fingerprint } from '../../core/bake-key.ts';
import { bakedStamp } from '../engine-baked.ts';
import { sourceFiles } from '../engine-preview.ts';
import { tsxTarget } from '../tsx-target.ts';
import { langSuffix } from './inputs.ts';
import type { Project, Target } from '../project.ts';
import { formatOf } from '../../core/tsx-tree.ts';
import { parseTsx } from '../tsx-parse.ts';

type Still = { frame: number; t: number; file: string };
export { COVER } from '../../core/frame-rpc.ts';

/** Where plain stills of a target go. */
export const stillsDir = (ctx: { outDir: string }, i: { asset?: string; composition?: string; lang?: string }) =>
  path.join(ctx.outDir, 'stills', (i.asset || i.composition) + langSuffix(i));

export async function coverStill(
  project: Project,
  outDir: string,
  tg: Target,
  frames: number[],
  theme: string | undefined,
  draw: (dir: string, frames: number[]) => Promise<Still[]>,
): Promise<Still[]> {
  const { key, fps } = keyerOf(project, tg, theme);
  const covers = path.join(outDir, 'covers');
  // Older covers could contain another composition's pixels after two renderers shared a scratch file.
  const result = frames.map((frame) => ({
    frame,
    t: frame / fps,
    file: path.join(covers, `${fingerprint(['cover-v2', tg.lang ?? '', key(frame)])}.png`),
  }));
  const missing = new Map(result.filter((s) => !fs.existsSync(s.file)).map((s) => [s.file, s.frame]));
  if (!missing.size) return result;
  const tmp = path.join(outDir, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmp, 'covers-'));
  try {
    const drawn = await draw(dir, [...missing.values()]);
    fs.mkdirSync(covers, { recursive: true });
    const destinations = [...missing.keys()];
    drawn.forEach((s, i) => {
      const file = destinations[i]!;
      try {
        fs.renameSync(s.file, file);
      } catch (error) {
        // Windows can refuse to replace a file another process already published and has open.
        if (!fs.existsSync(file)) throw error;
      }
    });
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** What a cover's frame is kept under, and the clock its frames count on. A JSON composition or an asset keys each
 * frame by what it shows (bakeFrameKeyer). A TSX composition (the engine draws it, ops/engine-draw.ts) has no compiled
 * document to key from here, so its frames are keyed by its source and every file it imports (moga.json included) with
 * the project's media and fonts (bakedStamp): an edit to it draws its covers again, an edit elsewhere does not. */
function keyerOf(project: Project, tg: Target, theme: string | undefined): { key: (frame: number) => string; fps: number } {
  const rel = tsxTarget(project.dir, tg);
  if (!rel) {
    const c = project.compiled(tg);
    return { key: bakeFrameKeyer(c, theme ?? c.meta.theme ?? 'light'), fps: c.meta.fps };
  }
  const { files } = sourceFiles(path.join(project.dir, rel));
  const source = fingerprint([
    'tsx',
    bakedStamp(project.dir),
    ...Object.keys(files)
      .sort()
      .flatMap((f) => [path.relative(project.dir, f), files[f]!]),
  ]);
  const fps = formatOf(parseTsx(fs.readFileSync(path.join(project.dir, rel), 'utf8')))?.fps || 30;
  return { key: (frame) => fingerprint([source, theme ?? '', frame]), fps };
}
