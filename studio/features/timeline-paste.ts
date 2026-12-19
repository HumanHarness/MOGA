// Copies of what is picked (docs/decisions/timeline.md §5): ⌘D duplicates it right after itself, ⌘C keeps it for ⌘V to
// paste at the playhead, in this composition or another; paste_elements, one change, one undo. In a track composition
// a copy goes on its own track, or up to the nearest track free at its time (a new one on top when none is): a copy
// never covers a clip. A copy into a track composition that lacks its track is refused and said. Copying keyframes (held-picked.ts) and elements share ⌘C and
// ⌘V: the last copied is pasted.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { deletable } from './delete-elements';
import { copyPickedKeys, keyClip } from './held-picked';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';

/** The elements ⌘C copied, and the composition they are in, for ⌘V. */
export const elementClip = scoped<{ from: string; elements: string[] } | null>(null);

function paste(input: { from: string; elements: string[]; at?: number }, w = here(), insert = false) {
  const name = untracked(timelineComposition);
  if (!name) return;
  const r = untracked(rows);
  const tracks = r?.layout === 'tracks';
  void rpc(
    'paste_elements',
    {
      composition: name,
      ...input,
      ...(tracks ? (insert ? { insert: true } : { free: true }) : {}),
      ...(r?.version && input.from === name ? { base: r.version } : {}),
    },
    w,
  ).then(
    (out: { elements: { element: string }[] }) =>
      w.run(() => {
        tell(tr('timeline.pasted', { count: out.elements.length }));
        return refresh();
      }),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}

/** ⌘D: what is picked, copied right after itself. False when nothing is. */
export function duplicatePicked(w = here()): boolean {
  const name = untracked(timelineComposition);
  const ids = deletable(untracked(selection));
  if (!name || !ids.length) return false;
  paste({ from: name, elements: ids }, w);
  return true;
}

/** ⌘C: the picked keyframes, else the picked elements, kept for ⌘V. False when nothing is picked. */
export function copyPicked(): boolean {
  if (copyPickedKeys()) {
    elementClip.set(null);
    return true;
  }
  const name = untracked(timelineComposition);
  const ids = deletable(untracked(selection));
  if (!name || !ids.length) return false;
  elementClip.set({ from: name, elements: ids });
  keyClip.set([]);
  tell(tr('timeline.copied', { count: ids.length }));
  return true;
}

/** ⌘V (when no keyframes are copied): the copied elements at the playhead, the earliest there. */
export function pasteElements(w = here()): boolean {
  const c = untracked(elementClip);
  if (!c) return false;
  const fps = untracked(rows)?.fps ?? 30;
  paste({ ...c, at: Math.round(untracked(playhead) * fps) / fps }, w);
  return true;
}

/** ⌘⇧V on a track composition: the copied elements at the playhead, inserted (paste_elements insert): what is there and
 * after it, on the tracks that sync, moves later to make room, a clip it lands inside cut there (#1890). */
export function pasteInsert(w = here()): boolean {
  const c = untracked(elementClip);
  if (!c || untracked(rows)?.layout !== 'tracks') return false;
  const fps = untracked(rows)?.fps ?? 30;
  paste({ ...c, at: Math.round(untracked(playhead) * fps) / fps }, w, true);
  return true;
}
