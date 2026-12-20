// The keyframes picked on the timeline panel's keyframe rows (key-pick.ts), and the drag that moves them: the `picked`
// adapter of held-value.ts. While it is dragged the stage follows the rows (the picked diamonds drawn that many frames over);
// letting go writes one move_keyframes (with Alt, copy: they stay where they were too), against the version the rows were read at, so a change made meanwhile elsewhere
// is refused and said, never written over. Delete (the delete shortcut) writes one delete_keyframes, an ease from the
// pick toolbar one ease_keyframes.
// Design: docs/decisions/timeline.md#keyframe-rows, §6 held gestures.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { playhead, refresh, tell, timelineComposition } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { keyId, keyOf, keysInput, pastedKeys, pickedAfter, type CopiedKey } from './key-pick';
import { sampler } from './param-now';
import { keyPicked } from './key-picked';
import { keyParams, rows } from './timeline-rows';
import { tuneAll, untune } from './preview-stage';
import { errorWords } from './error-words';

export { keyPicked } from './key-picked';
/** How many frames over the picked keyframes are drawn while they are held or being written (0: where they are). */
export const keyShift = scoped(0);
/** A box being drawn over the lanes to pick the keyframes inside it, in points from the lanes' top-left (null: none). */
export const keyBox = scoped<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

/** A drag of the picked keyframes: which, in which composition, at what frame rate, and the version of the rows it was
 * pressed on. */
export type PickedDrag = { composition: string; picked: ReadonlySet<string>; fps: number; version: string | null; copy?: boolean };
/** The picked keyframes are being copied (Alt+drag): drawn where they were as well as where they go. */
export const keyCopying = scoped(false);

export function pickedHeld(d: PickedDrag): Adapter {
  const w = here();
  const show = (by: number) =>
    w.run(() => {
      keyShift.set(by);
      keyCopying.set(!!d.copy && by !== 0);
    });
  // the stage draws the keyframes moved (Comp::tune's keyframes named as they were, moved `to`): each picked keyframe's
  // prop and moment as its element's values have them.
  const moved = (by: number): Record<string, Record<string, unknown>> => {
    const over: Record<string, Record<string, { key: { at: number; to: number; copy?: boolean }[]; still?: unknown }>> = {};
    if (!by) return over;
    const all = w.run(() => untracked(keyParams));
    const at = w.run(() => untracked(playhead));
    const selected = [...d.picked].map(keyOf);
    for (const k of selected) {
      const x = all[k.element]?.params.find((p) => p.name === k.name);
      const s = x?.stops?.find((q) => Math.round(q.t * d.fps) === k.frame);
      if (!x || !s) continue;
      const props = (over[k.element] ??= {});
      const change = (props[x.prop] ??= { key: [] });
      change.key.push({ at: s.t, to: s.t + by / d.fps, ...(d.copy ? { copy: true } : {}) });
    }
    for (const [id, props] of Object.entries(over)) {
      const p = all[id]!;
      for (const [prop, change] of Object.entries(props)) {
        const stops = p.params.find((x) => x.prop === prop)?.stops ?? [];
        const edits = new Map(change.key.map((k) => [k.at, k]));
        const moved = stops
          .flatMap((s) => {
            const edit = edits.get(s.t);
            if (!edit) return [s];
            const next = { ...s, t: edit.to };
            return d.copy ? [s, next] : [next];
          })
          .sort((a, b) => a.t - b.t);
        if (moved.some((s, i) => i && Math.round(s.t * d.fps) === Math.round(moved[i - 1]!.t * d.fps))) return {};
        change.still = sampler(moved, p.tokens ?? {}, p.theme ?? '')(at - p.start);
      }
    }
    return over;
  };
  return {
    key: 'timeline-picked-keys',
    frame: 'tuned',
    doc: () => 0,
    draw: (by) => {
      show(Number(by));
      w.run(() => tuneAll(moved(Number(by))));
    },
    write: (by) => {
      const n = Number(by);
      if (!n) return Promise.resolve(true);
      const base = d.version ? { base: d.version } : {};
      const copy = d.copy ? { copy: true } : {};
      return rpc('move_keyframes', { composition: d.composition, keys: keysInput(d.picked, d.fps), by: n, ...copy, ...base }, w).then(
        () =>
          w.run(() => {
            // Destination ids already include the displacement. Never apply it to the copies again.
            if (untracked(keyPicked) === d.picked) {
              show(0);
              keyPicked.set(pickedAfter(d.picked, n));
            }
            return true;
          }),
        (e: unknown) => (w.run(() => tell(errorWords(e))), false),
      );
    },
    // The stage keeps the preview until the written document has loaded.
    settle: async (written) => {
      const drawn = w.run(() => untune(written));
      if (!(await written.catch(() => false))) return drawn;
      await w.run(refresh);
      await drawn;
    },
    drop: (v) => {
      if (w.run(() => untracked(keyShift)) === v) show(0);
    },
    undraw: () => {
      show(0);
      void w.run(() => untune());
    },
  };
}

/** The picked keyframes moved under the hand by `by` frames: drawn, nothing written. */
export const holdPicked = (d: PickedDrag, by: number) => held().hold(pickedHeld(d), by);
/** Let go: written once, when they moved. */
export const dropPicked = (d: PickedDrag) => held().commit(pickedHeld(d).key);
/** The drag given up: they stay where they were. */
export const cancelPicked = (d: PickedDrag) => held().cancel(pickedHeld(d).key);

/** The picked keyframes eased with `ease` into each (the floating toolbar's ease), one change. */
export function easePicked(ease: string | number[], w = here(), picked: ReadonlySet<string> = keyPicked()) {
  const r = rows();
  if (!picked.size || !r) return;
  const base = r.version ? { base: r.version } : {};
  void rpc('ease_keyframes', { composition: timelineComposition(), keys: keysInput(picked, r.fps), ease, ...base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}

/** Delete with keyframes picked on the timeline: they go, one change. False when none are picked. */
export function deletePickedKeys(w = here(), picked: ReadonlySet<string> = keyPicked()): boolean {
  const r = rows();
  if (!picked.size || !r) return false;
  keyPicked.set(new Set([...keyPicked()].filter((id) => !picked.has(id))));
  const base = r.version ? { base: r.version } : {};
  void rpc('delete_keyframes', { composition: timelineComposition(), keys: keysInput(picked, r.fps), ...base }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** The keyframes copied on the timeline (the floating toolbar's copy), for ⌘V to paste at the playhead. */
export const keyClip = scoped<readonly CopiedKey[]>([]);

/** The picked keyframes copied, with their values and eases. False when none are picked. */
export function copyPickedKeys(picked: ReadonlySet<string> = keyPicked()): boolean {
  const fps = rows()?.fps ?? 30;
  const copied = [...picked].map(keyOf).flatMap((k) => {
    const p = keyParams()[k.element];
    const stop = p?.params.find((x) => x.name === k.name)?.stops?.find((s) => Math.round(s.t * fps) === k.frame);
    if (!p || !stop) return [];
    return [{ element: k.element, name: k.name, at: Math.round(p.start * fps) + k.frame, v: stop.v, ...(stop.ease !== undefined ? { ease: stop.ease } : {}) }];
  });
  if (!copied.length) return false;
  keyClip.set(copied);
  tell(tr('timeline.keys_copied', { count: copied.length }));
  return true;
}

/** ⌘X with keyframes picked: copies them for ⌘V and deletes them in one change. False when none are picked. */
export function cutPickedKeys(w = here(), picked: ReadonlySet<string> = keyPicked()): boolean {
  const r = rows();
  if (!picked.size || !r) return false;
  const fps = r.fps;
  const copied = [...picked].map(keyOf).flatMap((k) => {
    const p = keyParams()[k.element];
    const stop = p?.params.find((x) => x.name === k.name)?.stops?.find((s) => Math.round(s.t * fps) === k.frame);
    if (!p || !stop) return [];
    return [{ element: k.element, name: k.name, at: Math.round(p.start * fps) + k.frame, v: stop.v, ...(stop.ease !== undefined ? { ease: stop.ease } : {}) }];
  });
  if (!copied.length) return false;
  const base = r.version ? { base: r.version } : {};
  void rpc('delete_keyframes', { composition: timelineComposition(), keys: keysInput(picked, fps), ...base }, w).then(
    () =>
      w.run(() => {
        keyPicked.set(new Set([...keyPicked()].filter((id) => !picked.has(id))));
        keyClip.set(copied);
        tell(tr('timeline.keys_cut', { count: copied.length }));
        return refresh();
      }),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** ⌘V: the copied keyframes pasted at the playhead, the earliest there, one change (paste_keyframes); picked after.
 * False when none are copied. */
export function pasteKeys(w = here()): boolean {
  const copied = keyClip();
  const r = rows();
  if (!copied.length || !r) return false;
  const fps = r.fps;
  const starts = Object.fromEntries(Object.entries(keyParams()).map(([id, p]) => [id, Math.round(p.start * fps)]));
  const keys = pastedKeys(copied, Math.round(playhead() * fps), starts);
  if (!keys.length) return false;
  const base = r.version ? { base: r.version } : {};
  void rpc(
    'paste_keyframes',
    {
      composition: timelineComposition(),
      at: Math.round(playhead() * fps) / fps,
      keys: copied.map((k) => ({ element: k.element, value: k.name, t: k.at / fps, v: k.v, ...(k.ease !== undefined ? { ease: k.ease } : {}) })),
      ...base,
    },
    w,
  ).then(
    () => w.run(() => (keyPicked.set(new Set(keys.map(keyId))), refresh())),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** The values of the picked keyframes whose curves the curve area can show, those with the most picked first: each
 * with two keyframes or more. */
export function curvesOfPicked(picked: ReadonlySet<string> = keyPicked()): { element: string; name: string }[] {
  const count = new Map<string, { element: string; name: string; n: number }>();
  for (const k of [...picked].map(keyOf)) {
    const stops = keyParams()[k.element]?.params.find((x) => x.name === k.name)?.stops ?? [];
    if (stops.length < 2) continue;
    const id = `${k.element}\u0000${k.name}`;
    const c = count.get(id) ?? { element: k.element, name: k.name, n: 0 };
    count.set(id, { ...c, n: c.n + 1 });
  }
  return [...count.values()].sort((a, b) => b.n - a.n).map(({ element, name }) => ({ element, name }));
}
