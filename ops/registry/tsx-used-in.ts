// used_in for a TSX composition: which others place it, themselves or in one of their parts (ops/tsx-files.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { CompositionUse } from '../../core/timeline-rpc.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { compileTsx } from '../tsx-compile.ts';
import { hasParts, partsFolder, tsxCompositions } from '../tsx-files.ts';
import { parseTsx } from '../tsx-parse.ts';
import { tsxElements, tsxWhere } from '../tsx-where.ts';
import { index } from './tsx-read.ts';

export const IMPORT = /^\s*import\s+([\w$]+)\s+from\s+["']([^"']+)["']/;

/** `used_in` for a TSX composition: each element of another TSX composition that places it (an element whose tag is
 * the name the file imports it by), with the element it is in and its start and end where written. One that a part of
 * the composition places is named by its path from the composition. */
export async function tsxUsedIn(ctx: Context, rel: string): Promise<CompositionUse[]> {
  const dir = ctx.project.dir;
  const uses: CompositionUse[] = [];
  for (const f of tsxCompositions(dir)) {
    if (f === rel) continue;
    const w = hasParts(dir, f) && tsxWhere(ctx.project, f.slice('compositions/'.length, -'.tsx'.length));
    for (const e of w ? tsxElements(w) : [])
      if (e.src === rel && e.in?.file.startsWith(`${partsFolder(f)}/`))
        uses.push({ composition: f, element: e.ref, in: e.ref.split('/').slice(0, -1).join('/'), start: e.start, end: e.end });
    const tree = parseTsx(fs.readFileSync(path.join(dir, f), 'utf8'));
    const tags = new Set(
      tree.tops.flatMap((t) => {
        const m = IMPORT.exec(t.src);
        return m && path.posix.join(path.posix.dirname(f), m[2]!) === rel ? [m[1]!] : [];
      }),
    );
    if (!tags.size) continue;
    const placed: { id: string; in: string }[] = [];
    const walk = (els: TsxEl[], parent: string) => {
      for (const e of els) {
        if (tags.has(e.tag)) placed.push({ id: e.id, in: parent });
        walk(e.children, e.id);
      }
    };
    walk(tree.root, '');
    if (!placed.length) continue;
    const s = await compileTsx(dir, f);
    const by = s.composition ? index(s.composition.elements, s.composition.duration).by : new Map<string, { start?: number; end?: number }>();
    for (const p of placed)
      uses.push({ composition: f, element: p.id, in: p.in, start: by.get(p.id)?.start ?? 0, end: by.get(p.id)?.end ?? s.composition?.duration ?? 0 });
  }
  return uses;
}
