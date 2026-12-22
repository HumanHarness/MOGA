// Which of a project's files are written in its format (moga.json `format`, core/tsx-migrate.ts), and one of them moved
// to today's. Every path that moves a project uses these: convert_project on disk (ops/registry/convert-project.ts
// migrateFormat), a view of a public link in memory (ops/engine-preview.ts sourceFiles, ops/tsx-nodes.ts readTsx),
// and a composition imported from an older project (ops/tsx-exchange.ts tsxCopyInto), so none of them misses a folder.
import fs from 'node:fs';
import path from 'node:path';
import { printTree } from '../core/tsx-tree.ts';
import { migrateFrom } from '../core/tsx-migrate.ts';
import { parseTsx, TsxError } from './tsx-format-reader.ts';

/** The folders whose .tsx files the project's format describes: its compositions, its own components
 * (components/<tag>/) and the source packages it keeps (packages/). */
export const FORMAT_FOLDERS = ['compositions', 'components', 'packages'] as const;

/** Whether a file of the project (a path from its folder, with forward slashes) is written in the project's format. */
export const inFormat = (rel: string): boolean => rel.endsWith('.tsx') && FORMAT_FOLDERS.some((f) => rel.startsWith(f + '/'));

/** Every file of the project written in its format, from the project's folder, in a stable order. */
export function formatFiles(dir: string): string[] {
  return FORMAT_FOLDERS.flatMap((sub) => {
    const root = path.join(dir, sub);
    if (!fs.existsSync(root)) return [];
    return (fs.readdirSync(root, { recursive: true }) as string[])
      .map((f) => [sub, ...f.split(path.sep)].join('/'))
      .filter(inFormat)
      .sort();
  });
}

/** A file's text moved from format `from` to today's, with the notes on what moved; `text` is the file's own when
 * nothing changes. A file that does not parse is left as written, with why (`broken`). */
export function movedText(text: string, from: string): { text: string; notes: string[]; broken?: string } {
  let tree;
  try {
    tree = parseTsx(text);
  } catch (e) {
    if (e instanceof TsxError) return { text, notes: [], broken: e.message };
    throw e;
  }
  const m = migrateFrom(tree, from);
  return { text: m.tree === tree || JSON.stringify(m.tree) === JSON.stringify(tree) ? text : printTree(m.tree), notes: m.notes };
}
