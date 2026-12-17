// Library items dropped on the timeline (docs/decisions/timeline.md §7.3): videos, pictures, sounds and compositions
// carried from the library and let go over the lanes go in at the drop time, on the track under the hand (up to a free
// one, covering nothing) or above the layer under it, end to end in the order they were carried (add_elements); one
// change, one undo; the first is picked.
import { untracked, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { LibraryRow } from '../../core/library.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import { pickLayer } from './feedback';
import { changedSince } from './held-timing';
import { rows } from './timeline-rows';
import { magneticOn } from './timeline-gaps';

/** The timeline's lanes, while the panel shows: where they are, and the time and row under a point inside them. */
export const laneDrop = scoped<{ ref: ViewRef; at: (x: number, y: number) => { t: number; row: string | null; locked: boolean; newTrack?: number } } | null>(
  null,
);

/** What of the carried rows can go on a timeline: media that plays or shows, and compositions other than this one. */
export function droppable(carried: LibraryRow[], into: string) {
  return carried.flatMap((r) =>
    r.kind === 'media' && (r.media === 'video' || r.media === 'image' || r.media === 'audio')
      ? [{ media: r.name }]
      : r.kind === 'composition' && !r.inline && r.name !== into
        ? [{ composition: r.name }]
        : [],
  );
}

/** Lets carried library rows go at a point of the window: true when it was over the lanes (they go in there). */
export async function dropOnTimeline(carried: LibraryRow[], p: { x: number; y: number }, w = here()): Promise<boolean> {
  const lanes = untracked(laneDrop);
  const name = untracked(timelineComposition);
  const r = untracked(rows);
  if (!lanes || !name || !r) return false;
  const m = await lanes.ref.measure().catch(() => null);
  if (!m) return false;
  const lx = p.x - m.pagePosition.x;
  const ly = p.y - m.pagePosition.y;
  if (lx < 0 || ly < 0 || lx > m.bounds.size.width || ly > m.bounds.size.height) return false;
  const items = droppable(carried, name);
  if (!items.length) {
    w.run(() => tell(tr('timeline.drop_nothing')));
    return true;
  }
  const at = lanes.at(lx, ly);
  // at a seam between tracks, or above the top one, onto a new track made there (timeline-new-track.tsx)
  const where =
    at.newTrack !== undefined ? { newTrack: at.newTrack } : at.row === null || at.locked ? {} : r.layout === 'tracks' ? { track: at.row } : { row: at.row };
  // with the magnetic main track on, what is dropped on track 1 pushes what it lands on later (timeline-gaps.ts)
  const insert = r.layout === 'tracks' && at.row !== null && !at.locked && magneticOn(at.row) ? { insert: true } : {};
  await rpc(
    'add_elements',
    { composition: name, items, start: Math.max(0, Math.round(at.t * r.fps) / r.fps), ...where, ...insert, ...(r.version ? { base: r.version } : {}) },
    w,
  ).then(
    async (out: { elements: TimedElement[] }) => {
      await w.run(refresh);
      w.run(() => pickLayer('', out.elements[0]!.element));
    },
    (e: unknown) => w.run(() => tell(changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e))),
  );
  return true;
}
