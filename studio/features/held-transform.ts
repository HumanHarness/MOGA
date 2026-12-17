// The transform box's drag on the frame (transform-box.tsx): the `transform` adapter of held-value.ts. While it is dragged
// the box is drawn as changed and the stage draws the elements tuned there; letting go writes one transform_elements
// against the version the timeline's rows were read at (a change made meanwhile elsewhere is refused and said), and the
// stage keeps drawing it until it has loaded the write. Design: docs/decisions/timeline.md §7.19, §6 held gestures.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { PreviewBox } from '../../core/preview-boxes.ts';
import { changed, placementOf, type Change } from '../../core/transform-gesture.ts';
import { rpc } from '../api';
import { refresh, tell } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { changedSince } from './held-timing';
import { tuneAll, untune } from './preview-stage';

/** A drag of the picked elements' box: in which composition, at what moment, their boxes as pressed, and the version of
 * the rows it was pressed on. */
export type TransformDrag = { composition: string; at: number; boxes: PreviewBox[]; version: string | null };
/** The change drawn on the box while it is held or being written (null: the boxes as the stage draws them). */
export const transformShown = scoped<{ boxes: PreviewBox[]; change: Change } | null>(null);

export function transformHeld(d: TransformDrag): Adapter {
  const w = here();
  return {
    key: 'transform-box',
    frame: 'tuned',
    doc: () => ({}),
    draw: (v) => {
      const change = v as Change;
      w.run(() => transformShown.set({ boxes: d.boxes, change }));
      // flat boxes only: under a camera's perspective the frame's numbers are not the element's
      const over: Record<string, Record<string, unknown>> = {};
      // only what the drag changes: a prop the element does not have (a Text's anchorX) would not draw, and one
      // left as it is need not be set (the engine tunes a written value in place, without the server)
      const pressed = new Map(d.boxes.map((b) => [b.id, placementOf(b)] as const));
      for (const b of changed(d.boxes, change)) {
        const was = pressed.get(b.id);
        if (!b.flat || !was) continue;
        const props = Object.entries(placementOf(b)).filter(([k, v]) => Math.abs(v - was[k as keyof typeof was]) > 1e-6);
        if (props.length) over[b.id] = Object.fromEntries(props);
      }
      tuneAll(over);
    },
    write: (v) => {
      const change = v as Change;
      const one = d.boxes[0]!;
      return rpc(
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
        (e: unknown) => (w.run(() => tell(changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e))), false),
      );
    },
    settle: (written) => untune(written),
    drop: (v) => {
      if (w.run(() => untracked(transformShown))?.change === v) w.run(() => transformShown.set(null));
    },
    undraw: () => {
      w.run(() => transformShown.set(null));
      void untune();
    },
  };
}

/** The box dragged to `change`: drawn, nothing written. */
export const holdTransform = (d: TransformDrag, change: Change) => held().hold(transformHeld(d), change);
/** Let go: written once. */
export const dropTransform = (d: TransformDrag) => held().commit(transformHeld(d).key);
/** The drag given up (Escape, the press taken away): the elements stay where they were. */
export const cancelTransform = (d: TransformDrag) => held().cancel(transformHeld(d).key);
