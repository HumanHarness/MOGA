// The media files a composition draws or plays (FR1), the files it imports included, by path: what its preview waits on while a project's media still come (media-state.ts).
import fs from 'node:fs';
import path from 'node:path';
import { filePath } from './media-ids.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { mediaNamed, valueOf } from '../core/tsx-values.ts';
import { tsxImports } from './tsx-imports.ts';

const tsxFile = (dir: string, name: string) => path.join(dir, 'compositions', `${name}.tsx`);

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
