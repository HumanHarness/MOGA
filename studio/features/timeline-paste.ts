// Copies of what is picked (docs/decisions/timeline.md §5): ⌘D duplicates it right after itself, ⌘C keeps it for ⌘V to
// paste at the playhead, in this composition or another; paste_elements, one change, one undo. In a track composition
// a copy goes on its own track, or up to the nearest track free at its time (a new one on top when none is): a copy
// never covers a clip. A copy into a track composition that lacks its track is refused and said. Copying keyframes (held-picked.ts) and elements share ⌘C and
// ⌘V: the last copied is pasted.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, stillInProject } from '../api';
import { here, scoped } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { deletable, deletePicked } from './delete-elements';
import { focusedKey } from './key-edit';
import { copyPickedKeys, keyClip, keyPicked, pasteKeys } from './held-picked';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';

type Copied = { from: string; elements: string[]; fromVersion?: string };
const elementClip = scoped<Copied | null>(null);
const cutting = scoped<Promise<Copied | undefined> | null>(null);

function paste(input: Copied & { at?: number }, w = here(), insert = false) {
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
    cutting.set(null);
    elementClip.set(null);
    return true;
  }
  const name = untracked(timelineComposition);
  const ids = deletable(untracked(selection));
  if (!name || !ids.length) return false;
  cutting.set(null);
  const r = untracked(rows);
  elementClip.set({ from: name, elements: ids, ...(r?.layout === 'layers' ? { fromVersion: r.version ?? 'start' } : {}) });
  keyClip.set([]);
  tell(tr('timeline.copied', { count: ids.length }));
  return true;
}

/** The delete returns the source version only on success. A refused cut leaves the previous clipboard intact. */
export function cutPicked() {
  if (rows()?.layout !== 'layers' || keyPicked().size || focusedKey() || cutting()) return;
  const w = here();
  const pending = deletePicked({ cut: true });
  cutting.set(pending);
  void pending.then((c) =>
    w.run(() => {
      if (cutting() !== pending) return;
      cutting.set(null);
      if (!c) return;
      keyClip.set([]);
      elementClip.set(c);
    }),
  );
}

/** A quick ⌘X ⌘V waits for the cut and the new destination version, keeping the playhead frame of the press. */
export function pastePicked() {
  const pending = cutting();
  if (!pending) {
    if (!pasteKeys()) pasteElements();
    return;
  }
  const w = here(),
    current = stillInProject(w),
    name = timelineComposition(),
    at = playhead();
  void pending.then((c) => {
    if (c && current())
      w.run(() => {
        if (timelineComposition() === name && elementClip() === c) paste({ ...c, at }, w);
      });
  });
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
