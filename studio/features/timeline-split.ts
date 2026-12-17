// B: the picked element split in two at the playhead (split_element, docs/decisions/timeline.md §4), against the
// version the timeline's rows were read at when they are open, so a change made meanwhile elsewhere is refused and said.
// A playhead at or outside the element's edges, or an element it cannot split (locked, in a sequence, nested inline), is
// refused by the operation and its words shown. Alt+[ and Alt+] trim the picked element's head or tail to the playhead
// the same way (trim_elements to), as in Premiere.
import { t as tr } from 'nsh/i18n';
import { op, rpc } from '../api';
import { here } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { changedSince } from './held-timing';
import { rows } from './timeline-rows';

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
const said = (e: unknown) => (changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e));

/** Splits the picked element at the playhead's frame; false when no element is picked. */
export function splitPicked(w = here()): boolean {
  const p = atPlayhead();
  if (!p) return false;
  void rpc('split_element', { composition: p.composition, element: p.element, at: p.at, ...p.base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(said(e))),
  );
  return true;
}

/** Alt+[ / Alt+]: the picked element's head or tail trimmed to the playhead's frame; false when none is picked. */
export function trimToPlayhead(edge: 'head' | 'tail', w = here()): boolean {
  const p = atPlayhead();
  if (!p) return false;
  void rpc('trim_elements', { composition: p.composition, elements: [p.element], edge, to: p.at, ...p.base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(said(e))),
  );
  return true;
}

export function moveLayer(order: 'forward' | 'backward', element = atPlayhead()?.element, w = here()) {
  const row = rows()?.rows.find((r) => r.id === element);
  if (!row?.tsx || row.layer?.locked || !timelineComposition()) return;
  const base = rows()?.version;
  void op('edit_elements', { composition: timelineComposition(), elements: [{ element, order }], ...(base ? { base } : {}) }, w).then(
    () => w.run(refresh),
    (e) => w.run(() => tell(said(e))),
  );
}
