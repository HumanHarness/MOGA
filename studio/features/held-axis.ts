// An axis handle's drag on the frame (transform-box.tsx, core/axis-handles.ts, #2000): the `axis-handle` adapter of
// held-value.ts. While one of the arrows of an element in depth is dragged the stage draws it moved along that axis
// (its own x, y and z tuned, not written); letting go writes one transform_elements { shift } against the version the
// rows were read at (an element changed meanwhile, by an undo, an agent or another device, is refused and said), and
// the stage keeps drawing it until it has loaded the write. Escape, the responder taken away or a cancel write nothing.
// The arrows' geometry belongs to the press: the camera's projection then (the stage's box), never one read when the
// write lands, so a cut moved meanwhile does not change what the drag writes (formal/frame-gesture/AxisHandle.tla WriteIsOwn, WriteOnPressed).
// Design: docs/decisions/camera.md §10, timeline.md §6 held gestures.
import { untracked } from 'nsh';
import { tidyShift, type Depth, type Handle, type Vec } from '../../core/axis-handles.ts';
import { rpc } from '../api';
import { refresh, tell } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { tuneAll, untune } from './preview-stage';
import { errorWords } from './error-words';

const KEY = 'axis-handle';

/** A drag of one arrow: which element in which composition, at what moment, how it was seen at the press, the arrow,
 * and the version of the rows it was pressed on. */
export type AxisDrag = { composition: string; element: string; at: number; depth: Depth; handle: Handle; version: string | null };
/** Where the drag has the anchor: how far along the arrow, and the change of its own x, y and z that makes it. */
export type AxisMove = { by: number; shift: Vec };
/** The move drawn on the arrows while it is held or being written (null: as the stage draws the element). */
export const axisShown = scoped<{ drag: AxisDrag; move: AxisMove } | null>(null);

export function axisHeld(d: AxisDrag): Adapter {
  const w = here();
  return {
    key: KEY,
    frame: 'tuned',
    doc: () => null,
    draw: (v) => {
      const m = v as AxisMove;
      w.run(() => axisShown.set({ drag: d, move: m }));
      const own = d.depth.own;
      const shift = tidyShift(m.shift);
      tuneAll({ [d.element]: Object.fromEntries(Object.entries(shift).map(([a, by]) => [a, own['xyz'.indexOf(a)]! + by])) });
    },
    write: (v) => {
      const shift = tidyShift((v as AxisMove).shift);
      if (!Object.keys(shift).length) return Promise.resolve(true);
      return rpc(
        'transform_elements',
        { composition: d.composition, elements: [d.element], at: d.at, shift, ...(d.version ? { base: d.version } : {}) },
        w,
      ).then(
        () => (void w.run(refresh), true),
        (e: unknown) => (w.run(() => tell(errorWords(e))), false),
      );
    },
    settle: (written) => untune(written),
    drop: (v) => {
      if (w.run(() => untracked(axisShown))?.move === v) w.run(() => axisShown.set(null));
    },
    undraw: () => {
      w.run(() => axisShown.set(null));
      void untune();
    },
  };
}

/** The arrow dragged to `m`: drawn, nothing written. */
export const holdAxis = (d: AxisDrag, m: AxisMove) => held().hold(axisHeld(d), m);
/** Let go: written once. */
export const dropAxis = () => held().commit(KEY);
/** The drag given up (Escape, the press taken away): the element stays where it was. */
export const cancelAxis = () => held().cancel(KEY);
