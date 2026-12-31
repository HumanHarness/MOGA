// Library items dropped on the timeline (docs/decisions/timeline.md §7.3): videos, pictures, sounds and compositions
// carried from the library and let go over the lanes go in at the drop time, on the track under the hand (up to a free
// one, covering nothing) or above the layer under it, end to end in the order they were carried (add_elements); one
// change, one undo; the first is picked. On a track composition, carried to the line between two tracks or above the top
// one, a line shows there while carried and a new track there takes them (timeline-new-track.ts); with Alt, one new
// track each, all at the drop time. A subtitle file let go there becomes captions at its own times, following the clip
// it was let go on (captions.ts placeSubtitles).
import { untracked, type MouseEvent, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { LibraryRow } from '../../core/library.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import { pickLayer } from './feedback';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';
import { magneticOn } from './timeline-gaps';
import { importFiles, importPaths } from './imports';
import { heardAt, placeSubtitles } from './captions';

/** The timeline's lanes, while the panel shows: where they are, and the time and row under a point inside them. */
export const laneDrop = scoped<{
  ref: ViewRef;
  at: (x: number, y: number) => { t: number; row: string | null; locked: boolean; newTrack?: number; line?: number };
} | null>(null);

/** Whether library rows are being carried (assets-folders.tsx), so the lanes show where they would go. */
export const libraryCarried = scoped(false);

/** While library rows are carried over the lanes: where a new track would go (the line it is drawn on, points down the
 * lanes), and whether Alt is held (one new track each). */
export const dropHint = scoped<{ line: number | null; alt: boolean } | null>(null);

/** Library rows carried over the lanes: where a new track would go (null: none there), and whether Alt is held. */
export function hoverLanes(line: number | undefined, alt: boolean) {
  const h = untracked(dropHint);
  const at = untracked(rows)?.layout === 'tracks' ? (line ?? null) : null;
  if (h?.line !== at || h.alt !== alt) dropHint.set({ line: at, alt });
}

/** What the lanes' window listens to: library rows carried over it (the line where a new track would go, and whether
 * Alt is held), and files from the computer let go on it (brought in, then added there). */
export const laneDropProps = (rowAt: (y: number) => { line?: number }) => ({
  onMouseMove: (e: MouseEvent) => untracked(libraryCarried) && hoverLanes(rowAt(e.position.y).line, !!e.modifiers.alt),
  onMouseLeave: () => dropHint.set(null),
  onFileDrop: (e: Parameters<typeof dropFilesOnTimeline>[0]) => void dropFilesOnTimeline(e),
});

/** Where a point of the window is on the lanes (null: not over them). */
async function onLanes(p: { x: number; y: number }) {
  const lanes = untracked(laneDrop);
  if (!lanes) return null;
  const m = await lanes.ref.measure().catch(() => null);
  if (!m) return null;
  const lx = p.x - m.pagePosition.x;
  const ly = p.y - m.pagePosition.y;
  if (lx < 0 || ly < 0 || lx > m.bounds.size.width || ly > m.bounds.size.height) return null;
  return lanes.at(lx, ly);
}

/** What of the carried rows can go on a timeline: media that plays or shows, and compositions other than this one. */
export function droppable(carried: LibraryRow[], into: string) {
  return carried.flatMap<{ media: string } | { composition: string }>((r) =>
    // a video is listed as a reference, under media/ or linked where it is
    r.kind === 'reference' || (r.kind === 'media' && (r.media === 'image' || r.media === 'audio'))
      ? [{ media: r.name }]
      : r.kind === 'composition' && r.name !== into
        ? [{ composition: r.name }]
        : [],
  );
}

/** Lets carried library rows go at a point of the window: true when it was over the lanes (they go in there). */
export async function dropOnTimeline(carried: LibraryRow[], p: { x: number; y: number }, w = here()): Promise<boolean> {
  const alt = !!w.run(() => untracked(dropHint))?.alt;
  w.run(() => dropHint.set(null));
  const name = untracked(timelineComposition);
  if (!name || !untracked(rows)) return false;
  const at = await onLanes(p);
  if (!at) return false;
  await placed(
    droppable(carried, name),
    carried.flatMap((r) => (r.kind === 'media' && r.media === 'subtitle' ? [r.name] : [])),
    at,
    alt,
    w,
  );
  return true;
}

/** Files from the computer let go over the lanes (§7.3): brought into the project as the library's import does, then
 * added where they were let go, as library items are. */
export async function dropFilesOnTimeline(
  e: { uris: string[]; pagePosition?: { x: number; y: number }; files: { file: File | null; name: string }[] },
  w = here(),
) {
  const alt = !!w.run(() => untracked(dropHint))?.alt;
  w.run(() => dropHint.set(null));
  const at = e.pagePosition ? await onLanes(e.pagePosition) : null;
  if (!at) return;
  const got = await w.run(() => (e.files.length ? importFiles(e.files) : importPaths(e.uris)));
  const items = got.flatMap((f) => ('id' in f && (f.kind === 'video' || f.kind === 'image' || f.kind === 'audio') ? [{ media: f.id }] : []));
  const subtitles = got.flatMap((f) => ('id' in f && f.kind === 'subtitle' && f.id ? [`media:${f.id}`] : []));
  await placed(items, subtitles, at, alt, w);
}

/** What was let go: media and compositions added there, subtitle files made captions there. */
async function placed(items: Parameters<typeof addAt>[0], subtitles: string[], at: LaneAt, alt: boolean, w: ReturnType<typeof here>) {
  if (items.length || !subtitles.length) await addAt(items, at, alt, w);
  if (subtitles.length) await w.run(() => placeSubtitles(subtitles, at.t, heardAt(at.row, at.t)));
}

type LaneAt = NonNullable<Awaited<ReturnType<typeof onLanes>>>;

/** Adds items where they were let go: on the track or above the row under the hand, or on a new track there (with Alt,
 * one each); with Alt on a track, all at the drop time on the tracks above, one each (layout stack). One change. */
async function addAt(items: ({ media: string } | { composition: string })[], at: LaneAt, alt: boolean, w: ReturnType<typeof here>) {
  const name = untracked(timelineComposition);
  const r = untracked(rows);
  if (!name || !r) return;
  if (!items.length) return w.run(() => tell(tr('timeline.drop_nothing')));
  const tracks = r.layout === 'tracks';
  const stack = tracks && alt && items.length > 1 ? { layout: 'stack' as const } : {};
  const where =
    tracks && at.newTrack !== undefined
      ? { new_track: at.newTrack, ...stack }
      : at.row === null || at.locked
        ? {}
        : tracks
          ? { track: at.row, ...stack }
          : { row: at.row };
  // with the magnetic main track on, what is dropped on track 1 pushes what it lands on later (timeline-gaps.ts)
  const insert = tracks && !('layout' in where) && at.row !== null && !at.locked && magneticOn(at.row) ? { insert: true } : {};
  await rpc(
    'add_elements',
    { composition: name, items, start: Math.max(0, Math.round(at.t * r.fps) / r.fps), ...where, ...insert, ...(r.version ? { base: r.version } : {}) },
    w,
  ).then(
    async (out: { elements: TimedElement[] }) => {
      await w.run(refresh);
      w.run(() => pickLayer('', out.elements[0]!.element));
    },
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}
