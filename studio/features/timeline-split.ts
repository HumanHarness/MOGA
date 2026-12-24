// B: the picked element split in two at the playhead (split_element, docs/decisions/timeline.md §4), against the
// version the timeline's rows were read at when they are open, so a change made meanwhile elsewhere is refused and said.
// A playhead at or outside the element's edges, or an element it cannot split (locked, in a sequence, nested inline), is
// refused by the operation and its words shown. Alt+[ and Alt+] trim the picked element's head or tail to the playhead
// the same way (trim_elements to), as in Premiere.
import { op } from '../api';
import { here } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition, moveTarget } from '../store';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';
import { writeOnRows } from './own-writes';

/** The picked element, the playhead's frame, and the rows' version; null when no element is picked. */
function atPlayhead() {
  const s = selection();
  const name = timelineComposition();
  if (s?.scope !== 'layer' || !name) return null;
  const r = rows();
  const fps = r?.fps;
  return {
    composition: name,
    element: s.layer,
    at: fps ? `${Math.round(playhead() * fps)}f` : playhead(),
    base: r?.version ? { base: r.version } : {},
  };
}

/** Splits the picked element at the playhead's frame; false when no element is picked. */
export function splitPicked(w = here()): boolean {
  const p = atPlayhead();
  if (!p) return false;
  void writeOnRows('split_element', { composition: p.composition, element: p.element, at: p.at, ...p.base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** Alt+[ / Alt+]: the picked element's head or tail trimmed to the playhead's frame; false when none is picked. */
export function trimToPlayhead(edge: 'head' | 'tail', w = here()): boolean {
  const p = atPlayhead();
  if (!p) return false;
  void writeOnRows('trim_elements', { composition: p.composition, elements: [p.element], edge, to: p.at, ...p.base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** [ / ]: the picked element moved, its length kept, so its start (head) or end (tail) is at the playhead's frame
 * (move_elements by), as After Effects' [ and ] do; false when none is picked or it is there already. */
export function moveToPlayhead(edge: 'head' | 'tail', w = here()): boolean {
  const p = atPlayhead();
  const r = rows();
  const clip = r?.rows.flatMap((row) => row.clips).find((c) => c.element === p?.element);
  if (!p || !r || !clip) return false;
  const by = Math.round(playhead() * r.fps) - Math.round((edge === 'head' ? clip.start : clip.end) * r.fps);
  if (!by) return false;
  const target = moveTarget(p.composition);
  if (!target) return false;
  void writeOnRows('move_elements', { ...target, elements: [p.element], by, ...p.base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

export function moveLayer(order: 'forward' | 'backward', element = atPlayhead()?.element, w = here()) {
  const row = rows()?.rows.find((r) => r.id === element);
  if (!row?.tsx || row.layer?.locked || !timelineComposition()) return;
  const base = rows()?.version;
  void op('edit_elements', { composition: timelineComposition(), elements: [{ element, order }], ...(base ? { base } : {}) }, w).then(
    () => w.run(refresh),
    (e) => w.run(() => tell(errorWords(e))),
  );
}
