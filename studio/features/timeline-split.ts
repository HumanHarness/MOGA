// B: the picked element split in two at the playhead (split_element, docs/decisions/timeline.md §4), against the
// version the timeline's rows were read at when they are open, so a change made meanwhile elsewhere is refused and said.
// A playhead at or outside the element's edges, or an element it cannot split (locked, in a sequence, nested inline), is
// refused by the operation and its words shown.
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here } from '../scope';
import { composition, playhead, refresh, selection, tell } from '../store';
import { changedSince } from './held-timing';
import { rows } from './timeline-rows';

/** Splits the picked element at the playhead's frame; false when no element is picked. */
export function splitPicked(w = here()): boolean {
  const s = selection();
  const c = composition();
  if (s?.scope !== 'layer' || !c) return false;
  const r = rows();
  const fps = r?.fps;
  const at = fps ? `${Math.round(playhead() * fps)}f` : playhead();
  void rpc('split_element', { composition: c, element: s.layer, at, ...(r?.version ? { base: r.version } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e))),
  );
  return true;
}
