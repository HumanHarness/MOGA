// The fields of a change a later edit changed again: now neither what the change made nor what was there before.
// `changes` lists them per unit, and taking an element back leaves them as they are unless forced
// (ops/element-history.ts rollback; docs/decisions/studio.md#compare-mode).
import type { FieldChange } from './history.ts';
import { valueAt } from './trail.ts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A field of a change edited again since: before and after the change, and what the files hold now. */
export type Conflict = { path: string; before: unknown; after: unknown; now: unknown };

/** The fields of a unit a later edit changed again, in `doc` (the file as it is now). */
export function conflictsIn(u: { fields: FieldChange[] }, doc: unknown): Conflict[] {
  return u.fields.flatMap((x) => {
    const now = x.path === '/' ? doc : valueAt(doc, x.path);
    return same(now, x.after) || same(now, x.before) ? [] : [{ path: x.path, before: x.before, after: x.after, now }];
  });
}
