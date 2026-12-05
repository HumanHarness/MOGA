// What a change says it follows must be there: the feedback it answers (an id made up would link the change to nothing)
// and the refs it is based on, each kept as its full ref (a commit by its whole id). Run before the change is made.
import type { Context } from '../context.ts';
import { Library } from '../library.ts';
import * as refs from '../refs.ts';

/** Throws when a feedback id or a basis ref names nothing; turns the basis into full refs, less what the feedback says. */
export function checkChangeRefs(ctx: Context, who: { feedback?: string[]; basis?: string[] }) {
  if (who.feedback) {
    const lib = new Library(ctx.project);
    const missing = who.feedback.filter((id) => {
      try {
        lib.example(id);
        return false;
      } catch {
        return true;
      }
    });
    if (missing.length) throw new Error(`no feedback "${missing.join('", "')}" (search kind note and search kind example list it)`);
  }
  if (!who.basis) return;
  const missing = refs.missing(ctx, who.basis);
  if (missing.length) {
    const why = missing.map((r) => {
      try {
        refs.describe(ctx, r);
        return `"${r}"`;
      } catch (e) {
        return `"${r}" (${(e as Error).message})`;
      }
    });
    throw new Error(
      `nothing at ref ${why.join('; ')}. A basis names what the change followed, as search or lookup gave it (rule:layout/collision, rule:taste/<id>, feedback:<id>, commit:<id>, taste); leave out one you did not open. Nothing was changed`,
    );
  }
  // the feedback it answers already shows beside it: the basis is what else it followed
  const answers = new Set((who.feedback ?? []).map((id) => `feedback:${id}`));
  who.basis = [...new Set(who.basis.map((r) => refs.describe(ctx, r).ref))].filter((r) => !answers.has(r));
  if (!who.basis.length) delete who.basis;
}
