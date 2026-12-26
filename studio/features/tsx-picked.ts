// What is picked in the composition in TSX open in front (tsx-pick.ts says what can be): the tab column, the keyframe
// row, the timeline and the graph view all read it and set it, so a press in any of them picks the same thing
// everywhere. The Studio's own state, never written to a file, and kept for the file it was made in.
import { untracked } from 'nsh';
import { selection, type Selection } from '../store';
import { scoped, scopedComputed } from '../scope';
import { tsxOpen } from './tsx-open';
import { layersNamed, layersPick, NONE, shownPick, type TsxPick } from './tsx-pick';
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

/** What was picked on the timeline or the frame when the pick was last made here. */
const beside = scoped<Selection | null>(null);

/** The pick was let go of on the frame or by Esc or the toolbar's ✕: nothing is picked, though the graph stays on it. */
export const pickLetGo = () => !selection() && !!beside();

/** The last thing picked, here or on the timeline or the frame, whose clips are the file's layers: what an effect
 * chosen now goes on. */
export const newestPick = scopedComputed((): TsxPick => {
  const s = selection();
  const laid = s && s !== beside() ? layersNamed(tsxOpen()?.tree, s.picks?.map((p) => p.layer) ?? []) : [];
  return laid.length ? layersPick(laid) : tsxPick();
});

/** Picks this in the file open in front (nothing when no file is open). */
export function pickTsx(pick: TsxPick) {
  const open = tsxOpen();
  made.set(open ? { path: open.path, pick } : null);
  // a node picked is the Studio's pick too: the pick toolbar and 批注 (node-pick.ts)
  followTsxPick(open ? pick : { kind: 'none' });
  beside.set(untracked(selection));
}
