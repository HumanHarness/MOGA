// The transform box's drag on the frame (transform-box.tsx): the `transform` adapter of held-value.ts. While it is dragged
// the box is drawn as changed and the stage draws the elements tuned there; letting go writes one transform_elements
// against the version the timeline's rows were read at (a change made meanwhile elsewhere is refused and said), and the
// stage keeps drawing it until it has loaded the write. Design: docs/decisions/timeline.md §7.19, §6 held gestures.
import { untracked } from 'nsh';
import type { PreviewBox } from '../../core/preview-boxes.ts';
import { changed, placementOf, type Change } from '../../core/transform-gesture.ts';
import { refresh, selection, tell, timelineComposition } from '../store';
import { here, scopedComputed, scopedLinked } from '../scope';
import { held, picture, type Adapter } from './held-stage';
import { st } from './preview-stage';
import { followed } from './stage-follow';
import { errorWords } from './error-words';
import { writeOnRows } from './own-writes';

/** A drag of the picked elements' box: in which composition, at what moment, their boxes as pressed, and the version of
 * the rows it was pressed on. */
export type TransformDrag = { composition: string; at: number; boxes: PreviewBox[]; version: string | null };
/** The handles, name tab and hit testing share the same in-memory placement as the stage tune. */
const draft = scopedLinked<{ boxes: PreviewBox[]; change: Change; untilLoad?: number } | null>(() => (timelineComposition(), selection(), null));

// untune hands the written document to the stage before its boxes arrive. Keep the draft until that
// load supplies geometry, unless the user has already left the selection behind.
export const transformShown = scopedComputed(() => {
  const d = draft();
  if (d?.untilLoad === undefined) return d;
  const measured = followed();
  return measured && (measured.load ?? 0) < d.untilLoad ? d : null;
});

export function transformHeld(d: TransformDrag): Adapter {
  const w = here();
  return picture({
    key: 'transform-box',
    doc: () => ({}),
    draw: (v) => {
      const change = v as Change;
      const boxes = changed(d.boxes, change);
      w.run(() => draft.set({ boxes, change }));
      // flat boxes only: under a camera's perspective the frame's numbers are not the element's
      const over: Record<string, Record<string, unknown>> = {};
      // only what the drag changes: a prop the element does not have (a Text's anchorX) would not draw, and one
      // left as it is need not be set (the engine tunes a written value in place, without the server)
      for (const [i, b] of boxes.entries()) {
        if (!b.flat) continue;
        const was = placementOf(d.boxes[i]!);
        const next = placementOf(b);
        const props = Object.fromEntries(Object.entries(next).filter(([k, v]) => Math.abs(v - was[k as keyof typeof was]) > 1e-6));
        // The document can split scale across three props. Replace the whole product when resizing,
        // or a second stretch multiplies the first one's scaleX into the preview again.
        if ('scale' in props || 'scaleY' in props) Object.assign(props, { scale: next.scale, scaleX: next.scaleX, scaleY: next.scaleY });
        if (Object.keys(props).length) over[b.id] = props;
      }
      return over;
    },
    write: (v) => {
      const change = v as Change;
      const one = d.boxes[0]!;
      return writeOnRows(
        'transform_elements',
        {
          composition: d.composition,
          elements: d.boxes.map((b) => b.id),
          at: d.at,
          ...change,
          ...(change.anchor ? { size: { w: one.w, h: one.h } } : {}),
          spaces: Object.fromEntries(d.boxes.map((b) => [b.id, b.parent])),
          ...(d.version ? { base: d.version } : {}),
        },
        w,
      ).then(
        () => (void w.run(refresh), true),
        (e: unknown) => (w.run(() => tell(errorWords(e))), false),
      );
    },
    drop: (v) => {
      w.run(() => {
        const current = untracked(draft);
        if (current && current.change === v) draft.set({ ...current, untilLoad: st().loadSeq });
      });
    },
    undraw: () => {
      w.run(() => draft.set(null));
    },
  });
}

/** The box dragged to `change`: drawn, nothing written. */
export const holdTransform = (d: TransformDrag, change: Change) => held().hold(transformHeld(d), change);
/** Let go: written once. */
export const dropTransform = (d: TransformDrag) => held().commit(transformHeld(d).key);
/** The drag given up (Escape, the press taken away): the elements stay where they were. */
export const cancelTransform = (d: TransformDrag) => held().cancel(transformHeld(d).key);
