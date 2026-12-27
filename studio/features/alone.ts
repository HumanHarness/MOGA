// One element of a composition written in TSX looked at alone: a tab of the same file with `only` naming the element
// (docs/decisions/studio.md#only-compositions-open). It holds no copy: the file, its tree, its edits and its history are
// the composition's, and so are its clock and its comments. What differs is what the preview shows and plays: the
// element, over its own stretch, heard alone; and the tab column lists that element and what it holds.
import { untracked } from 'nsh';
import { isEffect } from '../../core/node-edits.ts';
import { findElement, inPicture } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { activeTab, openTab } from '../store';
import { scopedComputed } from '../scope';
import { reveal } from './tsx-opened';
import { tsxOpen } from './tsx-open';

/** The element the tab in front names, found in its file. */
const found = scopedComputed(() => {
  const t = activeTab();
  if (t?.kind !== 'tsx' || t.compare || !t.only) return null;
  const open = tsxOpen();
  // the tab brought to the front asks for its file: until that is in, the tree is another tab's
  return { id: t.only, ...(open?.path === t.name ? { tree: open.tree, at: findElement(open.tree, t.only) } : { tree: null, at: null }) };
});

/** The element the tab in front shows alone, by its id (or its path of ids); '' in any other tab, and once the element
 * is gone from the file (deleted, renamed): its tab shows the composition then, and the element again if it comes back
 * (an undo). */
export const aloneId = scopedComputed(() => {
  const f = found();
  return !f || (f.at && 'why' in f.at) ? '' : f.id;
});

/** The element the tab in front shows alone, once its file is read. */
export const aloneElement = scopedComputed((): TsxEl | null => {
  const at = found()?.at;
  return at && !('why' in at) ? at.el : null;
});

/** The ids of that element and everything in it; null in a tab that shows no element alone. */
export const aloneIds = scopedComputed((): ReadonlySet<string> | null => {
  const el = aloneElement();
  if (!el) return null;
  const ids = new Set<string>();
  const add = (e: TsxEl) => {
    if (e.id) ids.add(e.id);
    e.children.forEach(add);
  };
  add(el);
  return ids;
});

/** Its stretch on the composition's clock. */
export const aloneSpan = scopedComputed(
  () => {
    const f = found();
    if (!f?.at || 'why' in f.at) return null;
    const w = windowOf(f.tree, f.at.path);
    return 'why' in w ? null : { from: w.start, to: w.end };
  },
  { equals: (a, b) => a?.from === b?.from && a?.to === b?.to },
);

/** What only means something with the picture it acts on: a grade, a camera, the control others follow. Its tab keeps the
 * whole picture. */
const ACTS = new Set(['Grade', 'Adjustment', 'Camera', 'Null']);
const acts = (el: TsxEl) => {
  const tree = found()?.tree;
  return ACTS.has(el.tag) || isEffect(el) || (!!tree && inPicture(tree, el));
};
/** Whether the tab in front, an element's own, shows the whole picture its element acts on. */
export const aloneWhole = scopedComputed(() => {
  const el = aloneElement();
  return !!el && acts(el);
});
/** The sound the tab in front shows alone: it has no picture, so its waveform is drawn (alone-sound.tsx). */
export const aloneSound = scopedComputed(() => (aloneElement()?.tag === 'Audio' ? aloneId() : ''));

/** What the stage draws and plays in this tab; null in a tab that shows no element alone. */
export const aloneLook = scopedComputed(() => {
  if (!aloneId()) return null;
  const el = aloneElement();
  return !el || acts(el) ? { layers: [], hidden: [], heard: [] } : { layers: [el.id], hidden: [], heard: [el.id] };
});

/** Opens an element of the composition in front in a tab of its own, or goes to its tab. */
export function openAlone(id: string) {
  const t = untracked(activeTab);
  if (t?.kind !== 'tsx' || t.only === id) return;
  openTab({ kind: 'tsx', name: t.name, only: id, origin: t.origin, unverifiedSince: t.unverifiedSince });
  // its values are what its tab is for: open from the start
  reveal(id, undefined, true);
}
