// The keyframes picked on the timeline panel's keyframe rows (key-pick.ts), and the drag that moves them: the `picked`
// adapter of held-value.ts. While it is dragged only the rows move (the picked diamonds drawn that many frames over);
// letting go writes one move_keyframes (with Alt, copy: they stay where they were too), against the version the rows were read at, so a change made meanwhile elsewhere
// is refused and said, never written over. Delete (the delete shortcut) writes one delete_keyframes, an ease from the
// floating toolbar one ease_keyframes.
// Design: docs/decisions/timeline.md#keyframe-rows, §6 held gestures.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { composition, refresh, tell } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { changedSince } from './held-timing';
import { keysInput, pickedAfter } from './key-pick';
import { rows } from './timeline-rows';

/** The keyframes picked, by key-pick.ts's ids. */
export const keyPicked = scoped<ReadonlySet<string>>(new Set());
/** How many frames over the picked keyframes are drawn while they are held or being written (0: where they are). */
export const keyShift = scoped(0);
/** A box being drawn over the lanes to pick the keyframes inside it, in points from the lanes' top-left (null: none). */
export const keyBox = scoped<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

/** A drag of the picked keyframes: which, in which composition, at what frame rate, and the version of the rows it was
 * pressed on. */
export type PickedDrag = { composition: string; picked: ReadonlySet<string>; fps: number; version: string | null; copy?: boolean };
/** The picked keyframes are being copied (Alt+drag): drawn where they were as well as where they go. */
export const keyCopying = scoped(false);

const said = (e: unknown) => (changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e));

export function pickedHeld(d: PickedDrag): Adapter {
  const w = here();
  const show = (by: number) =>
    w.run(() => {
      keyShift.set(by);
      keyCopying.set(!!d.copy && by !== 0);
    });
  return {
    key: 'timeline-picked-keys',
    doc: () => 0,
    draw: (by) => show(Number(by)),
    write: (by) => {
      const n = Number(by);
      if (!n) return Promise.resolve(true);
      const base = d.version ? { base: d.version } : {};
      const copy = d.copy ? { copy: true } : {};
      return rpc('move_keyframes', { composition: d.composition, keys: keysInput(d.picked, d.fps), by: n, ...copy, ...base }, w).then(
        () => (w.run(() => keyPicked.set(pickedAfter(d.picked, n))), true),
        (e: unknown) => (w.run(() => tell(said(e))), false),
      );
    },
    // the rows keep the picked keyframes drawn where they were let go until they have read the move back
    settle: async (written) => {
      if (!(await written.catch(() => false))) return;
      await w.run(refresh);
    },
    drop: (v) => {
      if (w.run(() => untracked(keyShift)) === v) show(0);
    },
    undraw: () => show(0),
  };
}

/** The picked keyframes moved under the hand by `by` frames: drawn, nothing written. */
export const holdPicked = (d: PickedDrag, by: number) => held().hold(pickedHeld(d), by);
/** Let go: written once, when they moved. */
export const dropPicked = (d: PickedDrag) => held().commit(pickedHeld(d).key);
/** The drag given up: they stay where they were. */
export const cancelPicked = (d: PickedDrag) => held().cancel(pickedHeld(d).key);

/** The picked keyframes eased with `ease` into each (the floating toolbar's ease), one change. */
export function easePicked(ease: unknown, w = here(), picked: ReadonlySet<string> = keyPicked()) {
  const r = rows();
  if (!picked.size || !r) return;
  const base = r.version ? { base: r.version } : {};
  void rpc('ease_keyframes', { composition: composition(), keys: keysInput(picked, r.fps), ease, ...base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(said(e))),
  );
}

/** Delete with keyframes picked on the timeline: they go, one change. False when none are picked. */
export function deletePickedKeys(w = here(), picked: ReadonlySet<string> = keyPicked()): boolean {
  const r = rows();
  if (!picked.size || !r) return false;
  keyPicked.set(new Set([...keyPicked()].filter((id) => !picked.has(id))));
  const base = r.version ? { base: r.version } : {};
  void rpc('delete_keyframes', { composition: composition(), keys: keysInput(picked, r.fps), ...base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(said(e))),
  );
  return true;
}
