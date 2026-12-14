// What goes when something is deleted: what was made from it under out/ (renders, previews, sheets, stills), and the
// marks judged on it, kept (they list as gone) or deleted with their files. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { Library, type Example } from '../library.ts';
import { forget } from '../organize.ts';
import { rel } from './inputs.ts';

/** What was made from a composition or asset under out/: renders, previews and sheets. Removed with it. */
export function dropMade(ctx: Context, name: string) {
  const made: string[] = [];
  const mine = (f: string) => f === name || f.startsWith(name + '-') || f.startsWith(name + '.');
  for (const d of [ctx.outDir, path.join(ctx.outDir, 'preview')])
    if (fs.existsSync(d))
      for (const f of fs.readdirSync(d))
        if (mine(f)) {
          fs.rmSync(path.join(d, f), { recursive: true, force: true });
          made.push(rel(ctx, path.join(d, f)));
        }
  return made.length ? { removed: made } : {};
}
/** Marks on something deleted: kept (they list as gone, with their clip and snapshot) or deleted with their files. */
export function dropMarks(ctx: Context, on: (e: Example) => boolean, what: 'keep' | 'delete' = 'keep') {
  const lib = new Library(ctx.project);
  const ids = lib
    .examples()
    .filter(on)
    .map((e) => e.id);
  if (what === 'delete')
    for (const id of ids) {
      lib.remove(id);
      forget(ctx.project, { kind: 'example', name: id });
    }
  return ids.length ? { [what === 'delete' ? 'examples_deleted' : 'examples_kept']: ids } : {};
}
