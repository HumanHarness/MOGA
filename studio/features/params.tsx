// The values a person tunes on a code element or a component (element_params: a code element's params, a component's
// schema props), and the keyframes they make: what the tab column's part for an element's own tab (param-rows.tsx) and
// the play bar's diamonds (param-keys.tsx) both read and set. Each value has its own colour (a colour label, by its
// name), and so does each of its keyframes. The moments any of them has a keyframe at are the keyframes
// A, B, C. A value set lands where it rests, or, for one that has keyframes, on its keyframe at the playhead (a new one
// where there is none; set_param), so the agent and the person edit the same keyframes.
import { signal, Storage } from 'nsh';
import { op } from '../api';
import { here, scopedComputed } from '../scope';
import { playhead, playing, revision, tell } from '../store';
import { LABELS, type Label } from '../ui/labels';
import { layerFocus } from './layer-focus';
import { keyRow, paramLooks } from './param-looks';

export type ParamType = 'number' | 'color' | 'boolean' | 'text' | 'choice';
export type Stop = { t: number; v: unknown; ease?: unknown };
export type Param = {
  name: string;
  prop: string;
  label: string;
  type: ParamType;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  description?: string;
  value: unknown;
  keyable: boolean;
  stops?: Stop[];
};
/** element_params' answer: the element's place on its composition's clock, its values and the keyframes they make. */
export type Params = {
  element: string;
  type: string;
  tag?: string;
  start: number;
  end: number;
  fps: number;
  params: Param[];
  keys: { t: number; values: Record<string, unknown> }[];
  now?: Record<string, unknown>;
};

/** Counts the values set here: what was asked for before one is asked for again (the file's change follows). */
const mine = signal(0);
const asked = new Map<string, ReturnType<typeof signal<Params | null>>>();
/** element_params for an element (at a moment), asked once per key and kept for the last few. */
function ask(key: string, input: { composition: string; element: string; t?: number }): Params | null {
  let s = asked.get(key);
  if (!s) {
    const got = signal<Params | null>(null);
    s = got;
    asked.set(key, got);
    if (asked.size > 48) asked.delete(asked.keys().next().value!);
    void op<Params>('element_params', input)
      .then((a) => got.set(a))
      .catch(() => undefined);
  }
  return s() ?? null;
}
const keyOf = (f: { composition: string; layer: string }, n = mine()) => `${f.composition}#${f.layer}#${revision()}#${n}`;

/** The element in front's values and keyframes: its tab's element, asked again when its composition changes. The last
 * answer stays while the next one comes. */
export const params = scopedComputed<Params | null>((prev) => {
  const f = layerFocus();
  if (!f) return null;
  const a = ask(keyOf(f), { composition: f.composition, element: f.layer });
  return a ?? (prev && prev.element === f.layer ? prev : null);
});

export const frameOf = (t: number, fps: number) => Math.round(t * fps);
/** The playhead, as a moment of the element (seconds from its start, on a whole frame). */
export const momentOf = (p: Params) => Math.max(0, frameOf(playhead() - p.start, p.fps)) / p.fps;
/** The keyframe the playhead stands on, by its place in time (-1: between them). */
export const keyHere = scopedComputed(() => {
  const p = params();
  if (!p) return -1;
  const f = frameOf(momentOf(p), p.fps);
  return p.keys.findIndex((k) => frameOf(k.t, p.fps) === f);
});
/** A keyframe's letter: A, B, C… (after Z, its number). */
export const keyName = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

const looks = new WeakMap<Params, Record<string, Label>>();
/** A value's own colour: a colour label by its name (param-looks.ts), the same on its row, its chip and its keyframes
 * on the play bar, drawn in the theme's param-* colours (ui/param-look.ts). */
export const lookOf = (p: Params, name: string): Label => {
  let m = looks.get(p);
  if (!m)
    looks.set(
      p,
      (m = paramLooks(
        p.params.map((x) => x.name),
        LABELS,
      )),
    );
  return m[name] ?? LABELS[0];
};
/** The values that have keyframes, in the list's order. */
export const keyed = (p: Params) => p.params.filter((x) => x.stops?.length);

/** The value whose keyframes the play bar shows alone (its chip pressed); none: the row follows the value whose
 * keyframe is nearest the playhead. */
export const keyFilter = signal<string | null>(null);
/** Dragging time stops at keyframes near the pointer (the magnet in the tool row). Kept on this device. */
export const snapping = signal(true);
/** The curve area under the play bar is open (curve-area.tsx). Kept on this device, closed at first. */
export const curvesOpen = signal(false);
const save = () => void Storage.setItem('moga.params', JSON.stringify({ snap: snapping(), curves: curvesOpen() })).catch(() => {});
void Storage.getItem('moga.params')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as { snap?: boolean; curves?: boolean };
    snapping.set(s.snap !== false);
    curvesOpen.set(s.curves === true);
  })
  .catch(() => {});
export function setParamsView(s: { snap?: boolean; curves?: boolean }) {
  if (s.snap !== undefined) snapping.set(s.snap);
  if (s.curves !== undefined) curvesOpen.set(s.curves);
  save();
}

/** The value picked to show alone, while it still has keyframes. */
export const filtered = scopedComputed(() => {
  const p = params();
  const n = keyFilter();
  return p && n && p.params.some((x) => x.name === n && x.stops?.length) ? n : null;
});

/** The keyframes the play bar steps through and snaps to, on the composition's clock: the picked value's, or every
 * value's. */
export const marks = scopedComputed(() => {
  const p = params();
  if (!p || !layerFocus()) return [];
  const only = filtered();
  return keyed(p)
    .filter((x) => !only || x.name === only)
    .flatMap((x) => x.stops!.map((s) => ({ name: x.name, t: p.start + s.t })));
});
/** The play bar's keyframe row at the playhead: the value it follows (the picked one, or the one whose keyframe is
 * nearest), and one diamond per moment (param-looks.ts keyRow). */
const NO_ROW: ReturnType<typeof keyRow> = { follows: null, keys: [] };
export const row = scopedComputed(() => {
  const p = params();
  if (!p || !layerFocus()) return NO_ROW;
  const ks = keyed(p).map((x) => ({ name: x.name, ts: x.stops!.map((s) => p.start + s.t) }));
  return keyRow(ks, filtered(), playhead(), p.fps);
});
/** A moment dragged to on the play bar, caught by the nearest keyframe within `reach` seconds while snapping is on. */
export function snapTo(t: number, reach: number, skip?: number): number {
  if (!snapping()) return t;
  let best = t,
    d = reach;
  for (const m of marks())
    if (m.t !== skip && Math.abs(m.t - t) <= d) {
      d = Math.abs(m.t - t);
      best = m.t;
    }
  return best;
}

/** Each keyframed value at the playhead between keyframes (asked while it stands still; the last answer while it plays). */
const now = scopedComputed<Record<string, unknown> | null>((prev) => {
  const p = params();
  const f = layerFocus();
  if (!p || !f || !p.keys.length) return null;
  if (playing()) return prev ?? null;
  const fr = frameOf(momentOf(p), p.fps);
  return ask(`${keyOf(f)}@${fr}`, { composition: f.composition, element: f.layer, t: fr / p.fps })?.now ?? prev ?? null;
});

/** What is being set and not yet answered (or tuned in a keyframe's open value, key-edit.ts): shown at once, by the
 * value's name. */
export const draft = signal<Record<string, unknown>>({});
/** Forgets what was being set on one value: it shows as the document has it again. */
export const undraft = (name: string) => {
  const { [name]: _, ...rest } = draft();
  draft.set(rest);
};

/** A value's stop at the playhead, if it has one there. */
export const stopHere = (p: Params, x: Param) => x.stops?.find((s) => frameOf(s.t, p.fps) === frameOf(momentOf(p), p.fps));
/** A value as the rows show it: being set, its keyframe here, where it is at the playhead, or where it rests. */
export function shown(p: Params, x: Param): unknown {
  const d = draft();
  if (x.name in d) return d[x.name];
  if (!x.stops?.length) return x.value;
  return stopHere(p, x)?.v ?? now()?.[x.name] ?? x.stops[0]!.v;
}

/** The element a change is made on: its composition and id. */
export type Target = { composition: string; layer: string };
/** One change through set_param on `f` (the element in front unless named), then the answer asked for again at once (in
 * under the next count, so nothing shows the old value in between). `name` is the value drawn as being set meanwhile.
 * Resolves true once written and read again, false when it failed (said). */
function change(input: Record<string, unknown>, name: string, v?: unknown, f: Target | null = layerFocus()): Promise<boolean> {
  if (!f) return Promise.resolve(false);
  const w = here();
  if (v !== undefined) draft.set({ ...draft(), [name]: v });
  const at = { composition: f.composition, element: f.layer };
  return op('set_param', { ...at, ...input }, w)
    .then(() => op<Params>('element_params', at, w))
    .then((a) =>
      w.run(() => {
        const n = mine() + 1;
        asked.set(keyOf(f, n), signal<Params | null>(a));
        mine.set(n);
        undraft(name);
        return true;
      }),
    )
    .catch((e: Error) =>
      w.run(() => {
        undraft(name);
        tell(e.message);
        return false;
      }),
    );
}

/** Sets a value: where it rests, or for one with keyframes its keyframe at the playhead. `key` starts keyframes on one
 * that has none (at the playhead); `remove` takes its keyframe at the playhead away. */
export function setParam(x: Param, v: unknown, how: { remove?: boolean; key?: boolean } = {}) {
  const p = params();
  if (!p) return;
  const at = x.keyable && (x.stops?.length || how.key || how.remove) ? { t: momentOf(p) } : {};
  void change({ name: x.name, ...(how.remove ? { remove: true } : { value: v }), ...at }, x.name, how.remove ? undefined : v);
}
/** Sets one value's keyframe (seconds from the element's start) on element `f` to v. */
export const setStop = (f: Target, name: string, t: number, v: unknown) => change({ name, t, value: v }, name, v, f);
/** Moves one value's keyframe (seconds from the element's start) to another moment. */
export const moveStop = (name: string, t: number, to: number) => change({ name, t, to }, name);
/** Sets the curve into one value's keyframe. */
export const easeStop = (name: string, t: number, ease: unknown) => change({ name, t, ease }, name);
/** Takes one value's keyframe (seconds from the element's start) away. */
export const removeStop = (name: string, t: number) => change({ name, t, remove: true }, name);
/** Adds a keyframe to one value at a moment (seconds from the element's start), holding the value already there and
 * keeping its motion as it was (set_param split). */
export const splitAt = (name: string, t: number) => change({ name, t, split: true }, name);
/** Sets the same curve into several of one value's keyframes (seconds from the element's start), as one change; done
 * once the new keyframes are in params(). */
export const easeStops = (name: string, ts: number[], ease: unknown) => change({ name, ts, ease }, name);
