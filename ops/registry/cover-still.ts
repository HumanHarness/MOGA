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
  draw: (dir: string) => Promise<Still[]>,
): Promise<Still[]> {
  const c = project.compiled(tg);
  const key = bakeFrameKeyer(c, theme ?? c.meta.theme ?? 'light');
  const files = frames.map((n) => path.join(outDir, 'covers', `${fingerprint(['cover', tg.lang ?? '', key(n)])}.png`));
  const kept = (): Still[] => frames.map((frame, k) => ({ frame, t: frame / c.meta.fps, file: files[k]! }));
  if (files.every((f) => fs.existsSync(f))) return kept();
  const got = await draw(path.join(outDir, 'tmp', 'covers'));
  fs.mkdirSync(path.join(outDir, 'covers'), { recursive: true });
  got.forEach((s, k) => fs.renameSync(s.file, files[k]!));
  return kept();
}
