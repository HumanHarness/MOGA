// The values a person tunes on a code element or a component (element_params: a code element's params, a component's
// schema props), and the keyframes they make: what the tab column's part for an element's own tab (param-rows.tsx) and
// the play bar's diamonds (param-keys.tsx) both read and set. Each value has its own colour (a colour label, by its
// name), and so does each of its keyframes. The moments any of them has a keyframe at are the keyframes
// A, B, C. A value set lands where it rests, or, for one that has keyframes, on its keyframe at the playhead (a new one
// where there is none; set_param), so the agent and the person edit the same keyframes.
import { signal, Storage, untracked } from 'nsh';
import { op } from '../api';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { playhead, playing, revision, tell } from '../store';
import { LABELS, type Label } from '../ui/labels';
import type { Tokens } from '../../core/types.ts';
import { layerFocus } from './layer-focus';
import { nowOf } from './param-now';
import { paramLooks, rowFollows, rowPlan } from './param-looks';
import { aim, answer, dataOf, fail, IDLE, seqOf, sends, type ParamsSync, type Want } from './params-sync';
import { clampHeight, PLOT_DEFAULT } from './curve-zoom';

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
  /** The composition's theme and the tokens the stops name: what the values between keyframes are worked out in. */
  theme?: string;
  tokens?: Tokens;
};

/** Counts the values set here: what was asked for before one is asked for again (the file's change follows). */
const mine = signal(0);

/** The element in front, at the document's version: what the sync is aimed at (params-sync.ts). */
const wanted = scopedComputed<Want | null>(
  () => {
    const f = layerFocus();
    return f ? { composition: f.composition, element: f.layer, version: `${revision()}#${mine()}` } : null;
  },
  { equals: (a, b) => a === b || (!!a && !!b && a.composition === b.composition && a.element === b.element && a.version === b.version) },
);

/** One window's sync of its element's values: the state (params-sync.ts), the number the next request carries, and
 * who waits for the answer in flight. */
type Holder = { st: ParamsSync<Params>; seq: number; waiting: (() => void)[] };
const holder = perScope((): Holder => ({ st: IDLE, seq: 0, waiting: [] }));
/** Counts what the sync heard (an answer or a failure that moved it), so what reads it reads it again. */
const heard = scoped(0);

/** A move the sync made on what it heard: kept, and whoever waited for the answer let go once none is in flight. */
function settle(h: Holder, st: ParamsSync<Params>) {
  if (st === h.st) return; // an answer for an element or version since left behind
  h.st = st;
  if (seqOf(st) === undefined) for (const go of h.waiting.splice(0)) go();
  heard.update((n) => n + 1);
}
/** Aims the sync at what is wanted; a state that waits for a new number sends its one request (the element's stops,
 * no moment: the values at the playhead are worked out here). */
function drive(w: Want | null): ParamsSync<Params> {
  const h = holder();
  const next = aim(h.st, w, h.seq + 1);
  if (sends(h.st, next) && (next.s === 'loading' || next.s === 'refreshing')) {
    const { seq, want } = next;
    h.seq = seq;
    const win = here();
    void op<Params>('element_params', { composition: want.composition, element: want.element }, win).then(
      (a) => win.run(() => settle(h, answer(h.st, seq, a))),
      (e: Error) => win.run(() => settle(h, fail(h.st, seq, e?.message ?? String(e)))),
    );
  }
  if (seqOf(next) === undefined) for (const go of h.waiting.splice(0)) go();
  h.st = next;
  return next;
}
/** The sync of the element in front's values (params-sync.ts): idle, loading, ready, refreshing or error. */
export const paramsSync = scopedComputed<ParamsSync<Params>>(() => {
  heard();
  const w = wanted();
  return untracked(() => drive(w));
});
/** Resolves once no answer is in flight for the element in front (what was set here is shown). */
function settled(): Promise<void> {
  const h = holder();
  paramsSync();
  return seqOf(h.st) === undefined ? Promise.resolve() : new Promise((go) => h.waiting.push(go));
}

/** The element in front's values and keyframes: its tab's element, asked again when the document changes. The last
 * answer stays while the next one comes. */
export const params = scopedComputed<Params | null>(() => dataOf(paramsSync()) ?? null);

export const frameOf = (t: number, fps: number) => Math.round(t * fps);
/** The playhead, as a moment of the element (seconds from its start, on a whole frame). */
export const momentOf = (p: Params) => Math.max(0, frameOf(playhead() - p.start, p.fps)) / p.fps;
/** The playhead's frame in the element: what the values at the playhead follow (a move within a frame changes nothing). */
const nowFrame = scopedComputed(() => {
  const p = params();
  return p ? frameOf(momentOf(p), p.fps) : 0;
});
/** The keyframe the playhead stands on, by its place in time (-1: between them). */
export const keyHere = scopedComputed(() => {
  const p = params();
  if (!p) return -1;
  const f = nowFrame();
  // the keys are in time order: halved, so a baked path costs a scrub what a handful does
  let lo = 0,
    hi = p.keys.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    const g = frameOf(p.keys[m]!.t, p.fps);
    if (g === f) return m;
    if (g < f) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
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
/** The curve area's plot height (points), dragged by its grip (curve-tools.tsx). Kept on this device. */
export const curveHeight = signal(PLOT_DEFAULT);
const save = () => void Storage.setItem('moga.params', JSON.stringify({ snap: snapping(), curves: curvesOpen(), curveH: curveHeight() })).catch(() => {});
void Storage.getItem('moga.params')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as { snap?: boolean; curves?: boolean; curveH?: number };
    snapping.set(s.snap !== false);
    curvesOpen.set(s.curves === true);
    if (typeof s.curveH === 'number') curveHeight.set(clampHeight(s.curveH));
  })
  .catch(() => {});
export function setParamsView(s: { snap?: boolean; curves?: boolean; curveH?: number }) {
  if (s.snap !== undefined) snapping.set(s.snap);
  if (s.curves !== undefined) curvesOpen.set(s.curves);
  if (s.curveH !== undefined) curveHeight.set(clampHeight(s.curveH));
  save();
}

/** The value picked to show alone, while it still has keyframes. */
export const filtered = scopedComputed(() => {
  const p = params();
  const n = keyFilter();
  return p && n && p.params.some((x) => x.name === n && x.stops?.length) ? n : null;
});

/** The keyframes the play bar steps through and snaps to, on the composition's clock, in time order: the picked
 * value's, or every value's. */
export const marks = scopedComputed(() => {
  const p = params();
  if (!p || !layerFocus()) return [];
  const only = filtered();
  return keyed(p)
    .filter((x) => !only || x.name === only)
    .flatMap((x) => x.stops!.map((s) => ({ name: x.name, t: p.start + s.t })))
    .sort((a, b) => a.t - b.t);
});
/** The play bar's keyframe row (param-looks.ts rowPlan): its moments, one per frame, worked out once each time the
 * keyframes or the value picked change, never as the playhead moves. */
const NO_PLAN = rowPlan([], null, 30);
export const rowPlanned = scopedComputed(() => {
  const p = params();
  if (!p || !layerFocus()) return NO_PLAN;
  return rowPlan(
    keyed(p).map((x) => ({ name: x.name, ts: x.stops!.map((s) => p.start + s.t) })),
    filtered(),
    p.fps,
  );
});
/** The value the keyframe row follows at the playhead: the picked one, or the one whose keyframe is nearest (a binary
 * search per value). It changes, and the row is drawn again, only when another value's keyframe becomes the nearest. */
export const rowFollowing = scopedComputed(() => rowFollows(rowPlanned(), playhead()));
/** A moment dragged to on the play bar, caught by the nearest keyframe within `reach` seconds while snapping is on
 * (the keyframes in time order, found by binary search). */
export function snapTo(t: number, reach: number, skip?: number): number {
  if (!snapping()) return t;
  const ms = marks();
  let lo = 0,
    hi = ms.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (ms[m]!.t < t - reach) lo = m + 1;
    else hi = m;
  }
  let best = t,
    d = reach;
  for (let i = lo; i < ms.length && ms[i]!.t <= t + reach; i++) {
    const m = ms[i]!;
    if (m.t !== skip && Math.abs(m.t - t) <= d) {
      d = Math.abs(m.t - t);
      best = m.t;
    }
  }
  return best;
}

const samplers = new WeakMap<Params, (lt: number) => Record<string, unknown>>();
/** Each keyframed value at the playhead between keyframes, worked out here from the stops (param-now.ts): a scrub asks
 * for nothing. While playing it holds the last (the rows do not redraw every frame). */
const now = scopedComputed<Record<string, unknown> | null>((prev) => {
  const p = params();
  if (!p || !p.keys.length) return null;
  if (playing()) return prev ?? null;
  let at = samplers.get(p);
  if (!at) samplers.set(p, (at = nowOf(p.params, p.tokens ?? {}, p.theme ?? 'light')));
  return at(nowFrame() / p.fps);
});

/** What is being set and not yet answered (or tuned in a keyframe's open value, key-edit.ts): shown at once, by the
 * value's name. */
export const draft = signal<Record<string, unknown>>({});
/** Forgets what was being set on one value: it shows as the document has it again. */
export const undraft = (name: string) => {
  const { [name]: _, ...rest } = draft();
  draft.set(rest);
};
/** Forgets what was being set on one value only if it is still `v`: a value set again meanwhile keeps showing. */
const undraftIf = (name: string, v: unknown) => {
  if (v === undefined || untracked(draft)[name] === v) undraft(name);
};

/** A value's stop at the playhead, if it has one there. */
export function stopHere(p: Params, x: Param): Stop | undefined {
  const stops = x.stops;
  if (!stops?.length) return undefined;
  const f = frameOf(momentOf(p), p.fps);
  // in time order: halved, not walked (a baked path has thousands)
  let lo = 0,
    hi = stops.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    const g = frameOf(stops[m]!.t, p.fps);
    if (g === f) return stops[m];
    if (g < f) lo = m + 1;
    else hi = m - 1;
  }
  return undefined;
}
/** A value as the rows show it: being set, its keyframe here, where it is at the playhead, or where it rests. */
export function shown(p: Params, x: Param): unknown {
  const d = draft();
  if (x.name in d) return d[x.name];
  return stored(p, x);
}
/** A value as the document has it: its keyframe here, where it is at the playhead, or where it rests. */
export function stored(p: Params, x: Param): unknown {
  if (!x.stops?.length) return x.value;
  return stopHere(p, x)?.v ?? now()?.[x.name] ?? x.stops[0]!.v;
}

/** The element a change is made on: its composition and id. */
export type Target = { composition: string; layer: string };
/** One change through set_param on `f` (the element in front unless named), then the answer asked for again at once (a
 * new version of the values here, so nothing shows the old value in between). `name` is the value drawn as being set
 * meanwhile. Resolves true once written and read again, false when it failed (said). */
function change(input: Record<string, unknown>, name: string, v?: unknown, f: Target | null = layerFocus()): Promise<boolean> {
  if (!f) return Promise.resolve(false);
  const w = here();
  if (v !== undefined) draft.set({ ...draft(), [name]: v });
  const at = { composition: f.composition, element: f.layer };
  return op('set_param', { ...at, ...input }, w)
    .then(() =>
      w.run(() => {
        mine.set(mine() + 1);
        return settled();
      }),
    )
    .then(() =>
      w.run(() => {
        undraftIf(name, v);
        return true;
      }),
    )
    .catch((e: Error) =>
      w.run(() => {
        undraftIf(name, v);
        tell(e.message);
        return false;
      }),
    );
}

/** Sets a value: where it rests, or for one with keyframes its keyframe at the playhead. `key` starts keyframes on one
 * that has none (at the playhead); `remove` takes its keyframe at the playhead away. */
export function setParam(x: Param, v: unknown, how: { remove?: boolean; key?: boolean } = {}): Promise<boolean> {
  const p = params();
  if (!p) return Promise.resolve(false);
  const at = x.keyable && (x.stops?.length || how.key || how.remove) ? { t: momentOf(p) } : {};
  return change({ name: x.name, ...(how.remove ? { remove: true } : { value: v }), ...at }, x.name, how.remove ? undefined : v);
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
/** Smooths the run of one value's keyframes from `from` to `to` (seconds from the element's start) into `count`
 * keyframes with fitted speed curves (set_param fit), as one change. */
export const fitKeys = (name: string, from: number, to: number, count: number) => change({ name, fit: { from, to, count } }, name);
