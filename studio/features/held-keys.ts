// The keyframes held under the hand on the play bar: the adapters of held-value.ts for a keyframe dragged along the
// row (param-keys.tsx) and for a keyframe's value open over it (key-edit.ts, key-popover.tsx). Both draw on the stage
// with tune and write once with set_param, through the window's holder (held-stage.ts).
import { untracked } from 'nsh';
import { playhead } from '../store';
import { held, heldField, picture, type Adapter, removeHeld } from './held-stage';
import type { Bez, samplerOf } from './curve-maths';

import { easeStops, momentOf, type Target, type Param } from './params';
import { draft, frameOf, moveStop, params, removeStop, setStop, undraft, type Params } from './params';
import type { NodeAt } from '../param-data';

/** A value drawn on the stage while held: an element's by its id and prop, a node's (in TSX) by its id and attribute. */
const tuneAs = (element: string, prop: string, node: NodeAt | undefined, v: unknown): [string, string, unknown] => [
  node?.node ?? element,
  node?.attr ?? prop,
  v,
];

/** A keyframe dragged along the row: which (its value and moment on the composition's clock), and the element's values
 * as the drag started. Its held value is the moment it is at now. */
export type KeyDrag = { p: Params; name: string; t: number };

/** The adapter for a keyframe dragged to another moment: the playhead follows it and the stage shows the keyframe's
 * value there; written as a move of the keyframe when it lands on another frame. `show` draws where the drag is on the
 * row (param-keys.tsx). */
export function stopHeld(d: KeyDrag, show: (to: number | null) => void): Adapter {
  const { p } = d;
  const x = p.params.find((v) => v.name === d.name);
  const stop = x?.stops?.find((s) => frameOf(p.start + s.t, p.fps) === frameOf(d.t, p.fps));
  const value = stop?.v;
  const frame = (t: unknown) => frameOf(Number(t), p.fps);
  return picture({
    key: `stop:${p.element}:${d.name}:${frame(d.t)}`,
    doc: () => d.t,
    draw: (to) => {
      show(Number(to));
      playhead.set(Number(to));
      // the keyframe moved in the compiled composition, so the whole animation is drawn retimed (Comp::tune); a source
      // written with the tune holds its value instead (ops/engine-preview.ts writtenTune)
      if (x && stop && value !== undefined) return tuneAs(p.element, x.prop, x.node, { key: { at: stop.t, to: Number(to) - p.start }, still: value });
      return null;
    },
    write: (to) => (frame(to) === frame(d.t) ? Promise.resolve(true) : moveStop(d.name, d.t - p.start, Number(to) - p.start)),
    drop: () => show(null),
    undraw: () => {
      show(null);
    },
  });
}
/** The keyframe moves under the hand to `to` (on the composition's clock): drawn, nothing written. */
export const holdStop = (d: KeyDrag, to: number, show: (to: number | null) => void) => held().hold(stopHeld(d, show), to);
/** The keyframe let go: written once, when it landed on another frame. */
export const dropStop = (d: KeyDrag, show: (to: number | null) => void) => held().commit(stopHeld(d, show).key);
/** The drag given up (Escape): the keyframe stays where it was. */
export const cancelStop = (d: KeyDrag, show: (to: number | null) => void) => held().cancel(stopHeld(d, show).key);

/** A keyframe's value open over the row: where it is (the element's composition and id, the value's name and prop, the
 * keyframe's moment from the element's start) and what it held as it opened. */
export type OpenValue = { composition: string; element: string; name: string; prop: string; t: number; from: unknown; tsx?: string; node?: NodeAt };

/** The adapter for a keyframe's value open over the row: shown in its control and on the stage; written on the keyframe
 * once, as the value closes. */
export function openHeld(o: OpenValue): Adapter {
  return picture({
    key: `open:${o.element}:${o.name}:${o.t}`,
    doc: () => {
      const p = untracked(params);
      const x = p?.element === o.element ? p.params.find((v) => v.name === o.name) : undefined;
      return x?.stops?.find((s) => Math.abs(s.t - o.t) < 1e-6)?.v ?? o.from;
    },
    draw: (v) => {
      draft.set({ ...untracked(draft), [o.name]: v });
      // that keyframe's value in the compiled composition, so the frames around it ease to it (Comp::tune); a source
      // written with the tune holds the value
      return tuneAs(o.element, o.prop, o.node, { key: { at: o.t, value: v }, still: v });
    },
    write: (v) => setStop({ composition: o.composition, layer: o.element, ...(o.tsx ? { tsx: o.tsx } : {}) }, o.name, o.t, v),
    drop: (v) => {
      if (untracked(draft)[o.name] === v) undraft(o.name);
    },
    undraw: () => {
      undraft(o.name);
    },
  });
}
/** The open value moved by hand: drawn, nothing written. */
export const holdOpen = (o: OpenValue, v: unknown) => held().hold(openHeld(o), v);
/** The open value closed: written once, when it changed. */
export const closeOpen = (o: OpenValue) => held().commit(openHeld(o).key);
/** The open value put back to what it held as it opened. */
export const resetOpen = (o: OpenValue) => held().cancel(openHeld(o).key);
/** The open value's keyframe taken away: what was held on it goes with it, and the stage keeps drawing it until the
 * keyframe's removal has loaded. */
export function removeOpen(o: OpenValue | null, name: string, t: number) {
  if (o) {
    undraft(o.name);
    removeHeld(openHeld(o).key, () => removeStop(name, t));
  } else void removeStop(name, t);
}

type CurveDraft = { ts: number[]; ease: Bez };
/** Sample the curve just drawn, at the same moment as the stage. */
export function holdCurve(
  c: { p: Params; x: Param; key: string },
  target: Target | null,
  sm: () => ReturnType<typeof samplerOf>,
  show: (d: CurveDraft | null) => void,
  thaw: () => void,
) {
  return heldField<CurveDraft | null>(
    'curve:' + c.key,
    () => null,
    (v) => {
      show(v);
      if (!v) thaw();
    },
    () => ({ [c.x.node?.node ?? c.p.element]: { [c.x.node?.attr ?? c.x.prop]: sm().at(momentOf(c.p)) } }),
    (v) => (v ? easeStops(c.x.name, v.ts, v.ease, target) : Promise.resolve(false)),
  );
}
/** The curve let go: written, or given up once its value's keyframes are not known (timeline-rows.ts), which may be at
 * other times by then. */
export const letGoCurve = (h: ReturnType<typeof holdCurve>, known: boolean) => (known ? h.commit() : h.cancel());
