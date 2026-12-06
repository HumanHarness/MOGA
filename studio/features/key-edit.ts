// Editing one value's keyframes on the play bar's keyframe row, with that value picked (its chip): a press on a
// keyframe picks it out and takes the playhead there; a press on the one picked out opens its value (key-popover.tsx);
// Delete (the delete shortcut) takes it away. Where the playhead stands on no keyframe of the value, a hollow diamond
// there (the ghost) adds one with the value already there, the motion unchanged (set_param split), and opens its value.
// What is picked out lasts only while the playhead stands on it.
import { scoped, scopedComputed } from '../scope';
import { playhead, playing } from '../store';
import { seek } from './feedback';
import { filtered, frameOf, momentOf, params, removeStop, splitAt, stopHere } from './params';

/** The keyframe picked out: its element, its value's name and its frame on the composition's clock. */
export const keyFocus = scoped<{ element: string; name: string; frame: number } | null>(null);
/** The picked-out keyframe's value is open over the row; `fresh`: the keyframe was just added. */
export const valueOpen = scoped<{ fresh: boolean } | null>(null);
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

/** A press on one of the picked value's keyframes (t: on the composition's clock): picks it out and takes the playhead
 * there; on the one picked out, opens or closes its value. */
export function pressKey(name: string, t: number) {
  const p = params();
  if (!p) return;
  playing.set(false);
  const frame = frameOf(t, p.fps);
  const f = focusedKey();
  if (f && f.x.name === name && frameOf(f.p.start + f.s.t, p.fps) === frame) {
    valueOpen.set(valueOpen() || Date.now() - shut < 400 ? null : { fresh: false });
    return;
  }
  valueOpen.set(null);
  keyFocus.set({ element: p.element, name, frame });
  seek(t);
}

/** Picks out a keyframe that was just moved to t (composition's clock), its value closed. */
export function focusMoved(name: string, t: number) {
  const p = params();
  if (!p) return;
  valueOpen.set(null);
  keyFocus.set({ element: p.element, name, frame: frameOf(t, p.fps) });
}

/** The ghost pressed: a keyframe at the playhead holding the value there, picked out with its value open. */
export function addGhost() {
  const g = ghost();
  if (!g) return;
  playing.set(false);
  const t = momentOf(g.p);
  splitAt(g.x.name, t);
  keyFocus.set({ element: g.p.element, name: g.x.name, frame: frameOf(playhead(), g.p.fps) });
  valueOpen.set({ fresh: true });
}

/** Takes the picked-out keyframe away (the delete shortcut); false when none is picked out. */
export function deleteFocusedKey(): boolean {
  const f = focusedKey();
  if (!f || (f.x.stops?.length ?? 0) < 2) return !!f;
  removeStop(f.x.name, f.s.t);
  valueOpen.set(null);
  keyFocus.set(null);
  return true;
}
