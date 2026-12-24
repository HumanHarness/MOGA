// What is picked in the composition in TSX open in front (tsx-pick.ts says what can be): the tab column, the keyframe
// row, the timeline and the graph view all read it and set it, so a press in any of them picks the same thing
// everywhere. The Studio's own state, never written to a file, and kept for the file it was made in.
import { scoped, scopedComputed } from '../scope';
import { tsxOpen } from './tsx-open';
import { NONE, shownPick, type TsxPick } from './tsx-pick';
import { followTsxPick } from './node-pick';

export function renamePick(from: string, to: string) {
  made.update((m) => (m?.path === from ? { ...m, path: to } : m));
}

/** The pick as made, with the file it was made in. */
const made = scoped<{ path: string; pick: TsxPick } | null>(null);

/** What is picked in the file open in front. */
export const tsxPick = scopedComputed((): TsxPick => {
  const open = tsxOpen();
  const m = made();
  if (!open || !m || m.path !== open.path) return NONE;
  return shownPick(m.pick, open.tree);
});

/** Picks this in the file open in front (nothing when no file is open). */
export function pickTsx(pick: TsxPick) {
  const open = tsxOpen();
  made.set(open ? { path: open.path, pick } : null);
  // a node picked is the Studio's pick too: the pick toolbar and 批注 (node-pick.ts)
  followTsxPick(open ? pick : { kind: 'none' });
}
