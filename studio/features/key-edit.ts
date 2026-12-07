// Editing one value's keyframes on the play bar's keyframe row, with that value picked (its chip): a press on a
// keyframe picks it out and takes the playhead there; a press on the one picked out opens its value (key-popover.tsx);
// Delete (the delete shortcut) takes it away. Where the playhead stands on no keyframe of the value, a hollow diamond
// there (the ghost) adds one with the value already there, the motion unchanged (set_param split), and opens its value.
// What is picked out lasts only while the playhead stands on it.
// While its value is open, the value follows the hand on the stage (tune, once a display frame) and nothing is written;
// closing it in any way (done, a press outside, Escape, a press on its keyframe, the keyframe dragged, the keyframe
// leaving the playhead) writes it once, one history entry, when it changed. Reset puts back what it held as it opened.
import { untracked } from 'nsh';
import { scoped, scopedComputed } from '../scope';
import { playhead, playing } from '../store';
import { seek } from './feedback';
import { layerFocus } from './layer-focus';
import { draft, filtered, frameOf, momentOf, params, removeStop, setStop, shown, splitAt, stopHere, undraft, type Param, type Params } from './params';
import { tune, untune } from './preview-stage';
import { toWrite } from './value-tune';

/** The keyframe picked out: its element, its value's name and its frame on the composition's clock. */
export const keyFocus = scoped<{ element: string; name: string; frame: number } | null>(null);
/** The picked-out keyframe's value open over the row: where it is (the element's composition and id, the value's name
 * and prop, the keyframe's moment from the element's start), what it held as it opened, and `fresh`: the keyframe was
 * just added. */
export type ValueOpen = { fresh: boolean; composition: string; element: string; name: string; prop: string; t: number; from: unknown };
export const valueOpen = scoped<ValueOpen | null>(null);
/** When a press outside last closed the value (ms): the press on its own keyframe that closed it does not open it
 * again. */
let shut = 0;
export const shutNow = () => {
  shut = Date.now();
};

/** The keyframe picked out, while its value is the picked one and the playhead stands on it: the element's values,
 * the value and its stop. */
export const focusedKey = scopedComputed(() => {
  const f = keyFocus();
  const p = params();
  if (!f || !p || p.element !== f.element || filtered() !== f.name || frameOf(playhead(), p.fps) !== f.frame) return null;
  const x = p.params.find((v) => v.name === f.name);
  const s = x?.stops?.find((v) => frameOf(p.start + v.t, p.fps) === f.frame);
  return x && s ? { p, x, s } : null;
});

/** The hollow diamond at the playhead: the picked value has no keyframe there, and the playhead is on the element. */
export const ghost = scopedComputed(() => {
  const p = params();
  const n = filtered();
  const x = n ? p?.params.find((v) => v.name === n) : undefined;
  if (!p || !x?.keyable || playhead() < p.start - 1e-6 || playhead() > p.end + 1e-6 || stopHere(p, x)) return null;
  return { p, x };
});

const opened = (p: Params, x: Param, t: number, from: unknown, fresh: boolean): ValueOpen => ({
  fresh,
  composition: layerFocus()?.composition ?? '',
  element: p.element,
  name: x.name,
  prop: x.prop,
  t,
  from,
});

/** A press on one of the picked value's keyframes (t: on the composition's clock): picks it out and takes the playhead
 * there; on the one picked out, opens or closes its value. */
export function pressKey(name: string, t: number) {
  const p = params();
  if (!p) return;
  playing.set(false);
  const frame = frameOf(t, p.fps);
  const f = focusedKey();
  if (f && f.x.name === name && frameOf(f.p.start + f.s.t, p.fps) === frame) {
    if (valueOpen()) return closeValue();
    if (Date.now() - shut >= 400) valueOpen.set(opened(f.p, f.x, f.s.t, f.s.v, false));
    return;
  }
  closeValue();
  keyFocus.set({ element: p.element, name, frame });
  seek(t);
}

/** Picks out a keyframe that was just moved to t (composition's clock), its value closed. */
export function focusMoved(name: string, t: number) {
  const p = params();
  if (!p) return;
  closeValue();
  keyFocus.set({ element: p.element, name, frame: frameOf(t, p.fps) });
}

/** The ghost pressed: a keyframe at the playhead holding the value there, picked out with its value open. */
export function addGhost() {
  const g = ghost();
  if (!g) return;
  playing.set(false);
  closeValue();
  const t = momentOf(g.p);
  // what the new keyframe is made with: the value there now, which set_param split holds
  const from = shown(g.p, g.x);
  void splitAt(g.x.name, t);
  keyFocus.set({ element: g.p.element, name: g.x.name, frame: frameOf(playhead(), g.p.fps) });
  valueOpen.set(opened(g.p, g.x, t, from, true));
}

/** The open value moved by hand: shown at once (its control, its row) and on the stage, nothing written. */
export function tuneValue(v: unknown) {
  const o = valueOpen();
  if (!o) return;
  draft.set({ ...draft(), [o.name]: v });
  tune(o.element, o.prop, v);
}

/** Puts the open value back to what it held as it opened (for a keyframe just added, what it was made with). */
export function resetValue() {
  const o = valueOpen();
  if (!o) return;
  undraft(o.name);
  untune();
}

/** Closes the open value, writing it once (one history entry) when it changed; the stage keeps showing it until what
 * was written has loaded. */
export function closeValue() {
  const o = untracked(valueOpen);
  if (!o) return;
  valueOpen.set(null);
  const w = toWrite(o.name, o.from, untracked(draft));
  if (!w) {
    undraft(o.name);
    return untune();
  }
  untune(setStop({ composition: o.composition, layer: o.element }, o.name, o.t, w.value));
}

/** Takes the picked-out keyframe away (the delete shortcut, its value's delete button); false when none is picked out.
 * What was tuned on it goes with it. */
export function deleteFocusedKey(): boolean {
  const f = focusedKey();
  if (!f || (f.x.stops?.length ?? 0) < 2) return !!f;
  const o = valueOpen();
  valueOpen.set(null);
  if (o) undraft(o.name);
  untune(removeStop(f.x.name, f.s.t));
  keyFocus.set(null);
  return true;
}
