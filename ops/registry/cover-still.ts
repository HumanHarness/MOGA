// A library cover (studio/features/library-cover.tsx): frames of a composition or asset, kept as a file manager keeps
// thumbnails, by what each frame shows (core/bake-key.ts: its groups there, the nested compositions it shows, its
// tokens, theme and language), so opening a project again draws no cover that has not changed, and an edit draws again
// only the covers of what it touched. A picture replaced under the same name keeps its old cover until the frame changes.
import fs from 'node:fs';
import path from 'node:path';
import { bakeFrameKeyer, fingerprint } from '../../core/bake-key.ts';
import { langSuffix } from './inputs.ts';
import type { Project, Target } from '../project.ts';

type Still = { frame: number; t: number; file: string };
export const COVER = { type: 'boolean', description: 'A cover: kept, and drawn again only once what the frame shows changes' };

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
  const c = project.compiled(tg);
  const key = bakeFrameKeyer(c, theme ?? c.meta.theme ?? 'light');
  const covers = path.join(outDir, 'covers');
  // Older covers could contain another composition's pixels after two renderers shared a scratch file.
  const result = frames.map((frame) => ({
    frame,
    t: frame / c.meta.fps,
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
