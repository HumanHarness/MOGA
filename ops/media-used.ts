// The media files a composition or an asset draws or plays (FR1), nested compositions and the assets it uses included,
// by path (media ids resolved): what its preview waits on while a project's media still come (media-state.ts).
import fs from 'node:fs';
import path from 'node:path';
import { filePath, resolveMedia } from './media-ids.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { mediaNamed, valueOf } from '../core/tsx-values.ts';
import { tsxImports } from './tsx-imports.ts';
import { mediaIn } from './exchange.ts';
import type { Project } from './project.ts';

export function mediaUsed(p: Project, what: { composition: string } | { asset: string }): string[] {
  // a composition written in TSX names its media in its source: the Studio's preview of one redraws when a file it
  // names changes (media-state.ts redrawIfShown), which never happened while this read only JSON compositions
  if ('composition' in what && !p.list('compositions').includes(what.composition) && fs.existsSync(tsxFile(p.dir, what.composition)))
    return tsxMediaNamed(p.dir, what.composition);
  const doc = resolveMedia(p.dir, 'asset' in what ? p.assetDoc(what.asset) : p.stageDoc(what.composition)) as unknown as Record<string, unknown>;
  // a stage doc carries every asset of the project: only those its elements use count
  const { assets, ...rest } = doc;
  const named = JSON.stringify(rest);
  const used = Object.entries((assets as Record<string, unknown> | undefined) ?? {}).filter(([name]) => named.includes(JSON.stringify(name)));
  return [...mediaIn([rest, used.map(([, a]) => a)])].sort();
}

const tsxFile = (dir: string, name: string) => path.join(dir, 'compositions', `${name}.tsx`);

/** The compositions written in TSX (compositions/<name>.tsx), by name. */
export const tsxCompositionNames = (dir: string) =>
  fs.existsSync(path.join(dir, 'compositions'))
    ? fs
        .readdirSync(path.join(dir, 'compositions'))
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => f.slice(0, -4))
        .sort()
    : [];

/** The files of a TSX composition: its own and those it imports from the project, shader files included. */
function treesOf(dir: string, name: string): TsxTree[] {
  const trees = new Map<string, TsxTree>();
  const visit = (file: string) => {
    if (trees.has(file)) return;
    const tree = tsxReader().tree(fs.readFileSync(file, 'utf8'));
    trees.set(file, tree);
    for (const im of tsxImports(dir, { rel: path.relative(dir, file), tree })) {
      if (im.inside && fs.statSync(im.abs, { throwIfNoEntry: false })?.isFile()) visit(im.abs);
    }
  };
  visit(path.resolve(tsxFile(dir, name)));
  return [...trees.values()];
}

/** The media files a TSX composition names, whether the project holds them yet or not (one still to come is named
 * too). Pictures named only in a shader file count. */
export const tsxMediaNamed = (dir: string, name: string): string[] => [...new Set(treesOf(dir, name).flatMap((t) => mediaNamed(t.root)))].sort();

/** Whether a TSX composition plays the linked video at `file`, an absolute path outside the project. */
export function tsxPlays(dir: string, name: string, file: string): boolean {
  const within = (els: TsxEl[]): boolean =>
    els.some((e) => {
      const src = e.attrs.src === undefined ? undefined : valueOf(e.attrs.src);
      return (src?.kind === 'text' && path.resolve(dir, filePath(dir, src.text)) === file) || within(e.children);
    });
  return treesOf(dir, name).some((t) => within(t.root));
}
