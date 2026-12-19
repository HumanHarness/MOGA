// A 3D handle's drag on the frame (axis-gizmo.tsx; core/axis-handles.ts, core/axis-rings.ts, #2000): the `axis-handle`
// adapter of held-value.ts. While one of the arrows of an element in depth is dragged the stage draws it moved along
// that axis (its own x, y and z tuned, not written), while one of its rings is, turned about that axis (its own
// rotateX, rotateY and rotate tuned); letting go writes one transform_elements { shift } or { rotate: { x, y, z } }
// against the version the rows were read at (an element changed meanwhile, by an undo, an agent or another device, is
// refused and said), only the values the drag changed, and the stage keeps drawing it until it has loaded the write.
// Escape, the responder taken away or a cancel write nothing. The geometry belongs to the press: the camera's
// projection then (the stage's box) and the axes then (world or local), never ones read when the write lands, so a cut
// moved or the axes switched meanwhile does not change what the drag writes (formal/frame-gesture/AxisHandle.tla
// WriteIsOwn, WriteOnPressed; AxisRotate.tla PressedSpace).
// Design: docs/decisions/camera.md §10, timeline.md §6 held gestures.
import { untracked } from 'nsh';
import { tidyShift, type Depth, type Handle, type Vec } from '../../core/axis-handles.ts';
import { tidyTurn, type AxisSpace, type Ring } from '../../core/axis-rings.ts';
import { rpc } from '../api';
import { refresh, tell } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { tuneAll, untune } from './preview-stage';
import { errorWords } from './error-words';

const KEY = 'axis-handle';

/** A drag of one handle: which element in which composition, at what moment, how it was seen at the press, the axes
 * then, the arrow or the ring, and the version of the rows it was pressed on. */
export type AxisDrag = { composition: string; element: string; at: number; depth: Depth; space: AxisSpace; version: string | null } & (
  | { handle: Handle; turning?: never }
  | { turning: Ring; handle?: never }
);
/** Where the drag has it: an arrow's, how far along it and the change of its own x, y and z that makes it; a ring's,
 * how far round (degrees) and its own rotateX, rotateY and rotate then. */
export type AxisMove = { by: number; shift: Vec; angles?: never } | { by: number; angles: Vec; shift?: never };
/** The move drawn on the handles while it is held or being written (null: as the stage draws the element). */
export const axisShown = scoped<{ drag: AxisDrag; move: AxisMove } | null>(null);

/** What the move changes of its own values, as written: x, y and z (shift) or rotateX, rotateY and rotate. */
function change(d: AxisDrag, m: AxisMove): { attrs: Record<string, number>; input: Record<string, unknown> } | null {
  if (m.shift) {
    const shift = tidyShift(m.shift);
    const own = d.depth.own;
    return { attrs: Object.fromEntries(Object.entries(shift).map(([a, by]) => [a, own['xyz'.indexOf(a)]! + by])), input: { shift } };
  }
  const was = d.depth.turn?.angles;
  if (!was || !m.angles) return null;
  const rotate = tidyTurn(was, m.angles);
  const name = { x: 'rotateX', y: 'rotateY', z: 'rotate' } as const;
  return {
    attrs: Object.fromEntries(Object.entries(rotate).map(([a, by]) => [name[a as 'x'], was['xyz'.indexOf(a)]! + by])),
    input: { rotate },
  };
}

export function axisHeld(d: AxisDrag): Adapter {
  const w = here();
  return {
    key: KEY,
    frame: 'tuned',
    doc: () => null,
    draw: (v) => {
      const m = v as AxisMove;
      w.run(() => axisShown.set({ drag: d, move: m }));
      tuneAll({ [d.element]: change(d, m)?.attrs ?? {} });
    },
    write: (v) => {
      const c = change(d, v as AxisMove);
      const input = c?.input;
      if (!c || !Object.keys(Object.values(input!)[0] as object).length) return Promise.resolve(true);
      return rpc(
        'transform_elements',
        { composition: d.composition, elements: [d.element], at: d.at, ...input, ...(d.version ? { base: d.version } : {}) },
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

/** The handle dragged to `m`: drawn, nothing written. */
export const holdAxis = (d: AxisDrag, m: AxisMove) => held().hold(axisHeld(d), m);
/** Let go: written once. */
export const dropAxis = () => held().commit(KEY);
/** The drag given up (Escape, the press taken away): the element stays where it was. */
export const cancelAxis = () => held().cancel(KEY);
