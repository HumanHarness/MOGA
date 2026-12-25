// Where the demo teaser's elements are, for the seeds: its groups are in files of their own (compositions/teaser/), so a
// mark or a note names an element by its ids from the film down, and an edit names the file it is written in.
import path from 'node:path';
import type { Context } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tsxPlaceOf, tsxWhere } from '../ops/tsx-where.ts';

export function inTeaser(ctx: Context, id: string) {
  const w = tsxWhere(ctx.project, 'teaser')!;
  const e = tsxPlaceOf(w, id);
  if (!e) throw new Error(`the teaser has no ${id}`);
  return {
    ref: e.ref,
    name: e.name,
    file: path
      .relative(ctx.project.dir, path.resolve(ctx.project.dir, (e.in ?? w).file))
      .split(path.sep)
      .join('/'),
  };
}

/** Sets one attribute of an element of the teaser (`value` as source text), as a person or an agent in the Studio does. */
export function setInTeaser(ctx: Context, id: string, attr: string, value: string, said: { message?: string; feedback?: string[]; basis?: string[] } = {}) {
  const { file, name } = inTeaser(ctx, id);
  return registry.run('set_tsx_attr', { path: file, element: name, attr, value, ...said }, ctx);
}
