// The values a person tunes on a code element or a component (element_params: a code element's params, a component's
// schema props), and the keyframes they make: what the tab column's part for an element's own tab (param-rows.tsx) and
// the play bar's diamonds (param-keys.tsx) both read and set. Each value has its own colour (a colour label, by its
// name), and so does each of its keyframes. The moments any of them has a keyframe at are the keyframes
// A, B, C. A value set lands where it rests, or, for one that has keyframes, on its keyframe at the playhead (a new one
// where there is none; set_param), so the agent and the person edit the same keyframes.
import { signal, Storage, untracked } from 'nsh';
import { base, rpc } from '../api';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { activeTab, composition, playhead, playing, tell, timeline, tsxOpen, uiLocale } from '../store';
import { attrLabel, namedParams } from './attr-labels';
import { t as tr } from 'nsh/i18n';
import { paramWrites, paramsVersion } from '../timeline-read';
import { LABELS, type Label } from '../ui/labels';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { findElement } from '../../core/tsx-attr.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { valueFocus } from './adjusted';
import { aloneIds } from './alone';
import { tsxParamAt } from './tsx-sample';
import { colorOf, tokenList } from './choices';
import { tokenMap } from './curve-maths';
import { answeredDraft } from './param-draft';
import { nowOf, sampler } from './param-now';
import { paramLooks, rowPlan } from './param-looks';
import { aim, answer, dataOf, fail, IDLE, seqOf, sends, type ParamsSync, type Want } from './params-sync';
import { clampHeight, PLOT_DEFAULT } from './curve-zoom';
import { editTsx } from './tsx-open';
import { attributes, editParamKeys, paramsWithin, tsxParams, type KeptParams, type KeyAsk } from './tsx-keys';
import { soundKinds } from './sound-menu';

import type { Params, Param, Stop } from '../param-data';
import { errorWords } from './error-words';
import { inTurn, valuesMoving, valuesNow } from './timeline-rows';
export type { Param, Params, ParamType, Stop } from '../param-data';

/** The element in front, at the document's version: what the sync is aimed at (params-sync.ts). */
const wanted = scopedComputed<Want | null>(
  () => {
    const f = valueFocus();
    return f ? { project: base(), composition: f.composition, element: f.layer, version: JSON.stringify([paramsVersion(), timeline()?.paramsRequest]) } : null;
  },
  {
    equals: (a, b) =>
      a === b || (!!a && !!b && a.project === b.project && a.composition === b.composition && a.element === b.element && a.version === b.version),
  },
);

/** One window's sync of its element's values: the state (params-sync.ts), the number the next request carries, and
 * who waits for the answer in flight. */
type Holder = {
  st: ParamsSync<Params>;
  seq: number;
  waiting: (() => void)[];
  version?: string;
  reads: Map<string, { data?: Params; pending?: Promise<Params> }>;
};
const holder = perScope((): Holder => ({ st: IDLE, seq: 0, waiting: [], reads: new Map() }));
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
  let next = aim(h.st, w, h.seq + 1);
  if (sends(h.st, next) && (next.s === 'loading' || next.s === 'refreshing')) {
    const { seq, want } = next;
    h.seq = seq;
    if (h.version !== paramsVersion()) {
      h.version = paramsVersion();
      h.reads.clear();
    }
    const key = JSON.stringify([want.composition, want.element]);
    const tl = timeline();
    const row = tl?.composition === want.composition && tl.paramsVersion === paramsVersion() ? tl.rowParams?.[want.element] : undefined;
    const read = h.reads.get(key);
    const data = row?.element === want.element && row.keys ? { ...row, keys: row.keys } : read?.data;
    if (data) {
      next = answer(next, seq, data);
    } else {
      const win = here();
      const entry = read ?? {};
      h.reads.set(key, entry);
      const pending = (entry.pending ??= rpc('element_params', { composition: want.composition, element: want.element }, win).then(
        (result) => {
          const p = { ...result, keys: result.keys ?? [] };
          entry.data = p;
          entry.pending = undefined;
          return p;
        },
        (e: Error) => {
          entry.pending = undefined;
          throw e;
        },
      ));
      void pending.then(
        (a) => win.run(() => settle(h, answer(h.st, seq, a))),
        (e: Error) => win.run(() => settle(h, fail(h.st, seq, e?.message ?? String(e)))),
      );
    }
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
export const params = scopedComputed<Params | null>(() => {
  const tsx = tsxFront();
  if (tsx) return tsx;
  const p = dataOf(paramsSync());
  return p ? namedParams(p, uiLocale()) : null;
});

/** The values of the file's elements as last worked out, named in the Studio's language: another language names them again. */
const named = scopedComputed((): KeptParams => {
  uiLocale();
  return new WeakMap();
});

/** A composition in TSX in front (its tab): its node values with keyframes, read from the file's tree as it was last
 * read or written (tsx-keys.ts), the values of the play bar's keyframe row; null in any other tab. Worked out as
 * `params` reads it, which keeps it until the tree changes. */
const tsxFront = (): Params | null => {
  const o = activeTab()?.kind === 'tsx' ? tsxOpen() : null;
  if (!o) return null;
  const all = tsxParams(o.path, o.tree, true, attrLabel, soundKinds(), named());
  // one element looked at alone: its values and those of what it holds
  const own = aloneIds();
  return own ? paramsWithin(all, own) : all;
};

/** What the keyframe row's values belong to and its changes are made on: the element in front (valueFocus), or a
 * composition in TSX in front, by its file. */
export const keysFocus = scopedComputed<Target | null>(
  () => {
    const f = valueFocus();
    if (f) return { composition: f.composition, layer: f.layer };
    const path = activeTab()?.kind === 'tsx' ? tsxOpen()?.path : undefined;
    return path ? { composition: '', layer: path, tsx: path } : null;
  },
  { equals: (a, b) => a === b || (!!a && !!b && a.composition === b.composition && a.layer === b.layer && a.tsx === b.tsx) },
);

export const frameOf = (t: number, fps: number) => Math.round(t * fps);
/** The playhead, as a moment of the element (seconds from its start, on a whole frame; negative before start). */
export const momentOf = (p: Params) => frameOf(playhead() - p.start, p.fps) / p.fps + 0;
/** The playhead's frame in the element: what the values at the playhead follow (a move within a frame changes nothing). */
const nowFrame = scopedComputed(() => {
  const p = params();
  return p ? frameOf(momentOf(p), p.fps) : 0;
});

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

/** The value whose keyframes the play bar shows alone (its chip pressed); none: all
 * keyframes are shown. */
const focus = scoped<{ target: string; name: string } | null>(null);
const identity = (f: Target) => JSON.stringify([base(), f.tsx, f.composition, f.layer]);
export function focusParam(name: string | null, p = params()) {
  focus.set(name && p ? { target: identity(paramTarget(p)), name } : null);
}
export const focusedParam = scopedComputed(() => {
  const p = params(),
    f = focus(),
    target = keysFocus();
  if (!p || !f || !target || f.target !== identity(target) || identity(paramTarget(p)) !== f.target) return null;
  return p.params.find((x) => x.name === f.name && x.keyable) ?? null;
});
export const byName = scopedComputed(() => new Map(params()?.params.map((x) => [x.name, x])));
export function toggleKey(p: Params, x: Param) {
  focusParam(x.name, p);
  if (stopHere(p, x)) return setParam(p, x, undefined, { remove: true });
  const value = shown(p, x);
  return value === undefined ? Promise.resolve(false) : setParam(p, x, value, { key: true });
}

/** Dragging time stops at keyframes near the pointer (the magnet in the tool row). Kept on this device. */
export const snapping = signal(true);
/** The magnetic main track (N, track compositions): track 1 edits without leaving gaps. Off at first, kept on this
 * device (docs/decisions/timeline.md#state). */
export const magnetic = signal(false);
/** Preview the frame at the edge while trimming, shared by layer and track compositions on this device. */
export const edgeFollow = signal(false);
export const chipLimit = signal(5);
/** The curve area under the play bar is open (curve-area.tsx). Kept on this device, closed at first. */
export const curvesOpen = signal(false);
/** The curve area's plot height (points), dragged by its grip (curve-tools.tsx). Kept on this device. */
export const curveHeight = signal(PLOT_DEFAULT);
type ParamsView = { chipLimit?: number; snap?: boolean; magnetic?: boolean; edgeFollow?: boolean; curves?: boolean; curveH?: number };
const save = () =>
  void Storage.setItem(
    'moga.params',
    JSON.stringify({ chipLimit: chipLimit(), snap: snapping(), magnetic: magnetic(), edgeFollow: edgeFollow(), curves: curvesOpen(), curveH: curveHeight() }),
  ).catch(() => {});
void Storage.getItem('moga.params')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as ParamsView;
    if (s.chipLimit && [3, 5, 8].includes(s.chipLimit)) chipLimit.set(s.chipLimit);
    snapping.set(s.snap !== false);
    magnetic.set(s.magnetic === true);
    edgeFollow.set(s.edgeFollow === true);
    curvesOpen.set(s.curves === true);
    if (typeof s.curveH === 'number') curveHeight.set(clampHeight(s.curveH));
  })
  .catch(() => {});
export function setParamsView(s: ParamsView) {
  if (s.chipLimit !== undefined) chipLimit.set(s.chipLimit);
  if (s.snap !== undefined) snapping.set(s.snap);
  if (s.magnetic !== undefined) magnetic.set(s.magnetic);
  if (s.edgeFollow !== undefined) edgeFollow.set(s.edgeFollow);
  if (s.curves !== undefined) curvesOpen.set(s.curves);
  if (s.curveH !== undefined) curveHeight.set(clampHeight(s.curveH));
  save();
}

// Keep focus when the last key is removed so the first can be placed again.
export const filtered = scopedComputed(() => focusedParam()?.name ?? null);

/** The keyframes the play bar steps through and snaps to, on the composition's clock, in time order: the picked
 * value's, or every value's. */
export const marks = scopedComputed(() => {
  const p = params();
  if (!p || !keysFocus()) return [];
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
  if (!p || !keysFocus()) return NO_PLAN;
  return rowPlan(
    keyed(p).map((x) => ({ name: x.name, ts: x.stops!.map((s) => p.start + s.t) })),
    filtered(),
    p.fps,
  );
});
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
const undraftIf = (name: string, v: unknown) => draft.set(answeredDraft(untracked(draft), name, v));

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
export const draftName = (p: Params, x: Param) => JSON.stringify([composition(), p.element, x.name]);
export function shown(p: Params, x: Param): unknown {
  const d = draft(),
    key = draftName(p, x);
  if (key in d) return d[key];
  if (params()?.element === p.element && x.name in d) return d[x.name];
  return stored(p, x);
}
// The inspector holds its values during playback. Sample only the selected
// track for the live readout, using the same clock, drafts and easing.
const liveSampler = scopedComputed(() => {
  const p = params(),
    x = focusedParam();
  return p && x?.stops?.length ? sampler(x.stops, p.tokens ?? {}, p.theme ?? 'light') : null;
});
export const liveValue = scopedComputed(() => {
  const p = params(),
    x = focusedParam();
  if (!p || !x) return undefined;
  const d = draft();
  if (draftName(p, x) in d || x.name in d || !x.stops?.length) return shown(p, x);
  return stopHere(p, x)?.v ?? liveSampler()?.(momentOf(p)) ?? x.stops[0]!.v;
});

/** A value as the document has it: its keyframe here, where it is at the playhead, or where it rests. */
export function stored(p: Params, x: Param): unknown {
  if (!x.stops?.length) return x.value;
  if (p.tsx && (x.prop === 'd' || x.type === 'color')) {
    const value = tsxParamAt(
      x,
      momentOf(p),
      p.fps,
      () => tokenMap(tokenList(p.tsx)),
      (s) => colorOf(s, p.tsx),
    );
    if (value !== undefined || x.prop === 'd') return value;
  }
  if (params()?.element === p.element) return stopHere(p, x)?.v ?? now()?.[x.name] ?? x.stops[0]!.v;
  let at = samplers.get(p);
  if (!at) samplers.set(p, (at = nowOf(p.params, p.tokens ?? {}, p.theme ?? 'light')));
  return stopHere(p, x)?.v ?? at(momentOf(p))[x.name] ?? x.stops[0]!.v;
}

/** The element a change is made on: its composition and id; for a composition in TSX, its file (`tsx`, also its id). */
export type Target = { composition: string; layer: string; tsx?: string };
export function paramTarget(p: Params): Target {
  return p.tsx ? { composition: '', layer: p.tsx, tsx: p.tsx } : { composition: composition(), layer: p.element };
}
/** One change through set_param on `f` (the element in front unless named), then the answer asked for again at once (a
 * new version of the values here, so nothing shows the old value in between). `name` is the value drawn as being set
 * meanwhile. Resolves true once written and read again, false when it failed (said). */
function change(
  input: Omit<RpcInput<'set_param'>, 'composition' | 'element'>,
  name: string,
  v?: unknown,
  f: Target | null = keysFocus(),
  start?: number,
): Promise<boolean> {
  if (!f) return Promise.resolve(false);
  const w = here();
  if (v !== undefined) draft.set({ ...draft(), [name]: v });
  if (f.tsx) return changeTsx(f.tsx, input, name, v);
  const at = { composition: f.composition, element: f.layer };
  // after a write of the same value from a keyframe row that waited for a move (held-key.ts)
  const sent = inTurn(
    `${at.composition}/${at.element}:${input.name ?? name}`,
    () => moment(input, at, start, w),
    // gone with the move, or the window left the project: nothing to write it on
    async (input) => (input ? rpc('set_param', { ...at, ...input }, w).then(() => true) : false),
    w,
  );
  return sent
    .then(async (written) => {
      if (written)
        await w.run(() => {
          paramWrites.update((n) => n + 1);
          return settled();
        });
      return written;
    })
    .then((written) =>
      w.run(() => {
        undraftIf(name, v);
        return written;
      }),
    )
    .catch((e: Error) =>
      w.run(() => {
        undraftIf(name, v);
        tell(errorWords(e));
        return false;
      }),
    );
}

/** `input` with its moment (`t`, seconds from the element's start when it showed starting at `start`) from where the
 * element starts once a move that changes other clips landed: that move may have moved or trimmed it (#2434). */
async function moment<I extends { t?: number }>(
  input: I,
  at: { composition: string; element: string },
  start: number | undefined,
  w = here(),
): Promise<I | undefined> {
  if (start === undefined || input.t === undefined || !valuesMoving(w)) return input;
  const now = await valuesNow(at.composition, at.element, w);
  return now && { ...input, t: input.t + start - now.start };
}

/** One change of a node value's keyframes in a composition in TSX: worked out on its keyframe list (tsx-keys.ts
 * keyEdit) and written with write_tsx_nodes (tsx-open.ts editTsx), which says in the tab column that it is writing and
 * why it was refused; a change the list cannot take is said here, with why, and nothing is written. */
function changeTsx(path: string, input: KeyAsk & { name?: string }, name: string, v: unknown): Promise<boolean> {
  const p = untracked(params);
  const x = p?.tsx === path ? p.params.find((y) => y.name === (input.name ?? name)) : undefined;
  const at = x?.node;
  const tree = untracked(tsxOpen)?.tree;
  if (!p || !at || !tree) {
    undraftIf(name, v);
    return Promise.resolve(false);
  }
  const found = 'element' in at ? findElement(tree, at.element) : null;
  const item = 'layer' in at ? findNode(tree.root, at.layer, at.node) : found && 'el' in found ? found.el : undefined;
  const src = item && attributes(item, tree)[at.attr];
  const done = (ok: boolean) => {
    undraftIf(name, v);
    return ok;
  };
  if (!item) return Promise.resolve(done(false));
  const r = editParamKeys(x, src, input, p.fps);
  if ('refused' in r) {
    tell(r.refused === 'life_range' ? tr('error.key_life_range', { attr: at.attr }) : tr(`preview.tsx_key_refused.${r.refused}`));
    return Promise.resolve(done(false));
  }
  if (r.src === src) return Promise.resolve(done(true));
  if ('element' in at) return editTsx({ set: { element: at.element, attr: at.attr, value: r.src } }).then(done);
  return editTsx({ layer: at.layer, edit: { edit: 'value', node: at.node, attr: at.attr, value: r.src } }).then(done);
}
function findNode(els: TsxEl[], layer: string, node: string): TsxEl | undefined {
  for (const e of els) {
    if (e.tag === 'Layer' && e.id === layer) return e.children.find((c) => c.id === node);
    const inner = findNode(e.children, layer, node);
    if (inner) return inner;
  }
  return undefined;
}

/** Sets a value: where it rests, or for one with keyframes its keyframe at the playhead. `key` starts keyframes on one
 * that has none (at the playhead); `remove` takes its keyframe at the playhead away. */
export function setParam(p: Params, x: Param, v: unknown, how: { remove?: boolean; key?: boolean } = {}, target: Target = paramTarget(p)): Promise<boolean> {
  const at = x.keyable && (x.stops?.length || how.key || how.remove) ? { t: momentOf(p) } : {};
  return change(
    { name: x.name, ...(how.remove ? { remove: true } : { value: v }), ...at },
    target.tsx ? x.name : draftName(p, x),
    how.remove ? undefined : v,
    target,
    p.start,
  );
}
/** Sets one value's keyframe (seconds from the element's start) on element `f` to v. */
export const setStop = (f: Target, name: string, t: number, v: unknown) => change({ name, t, value: v }, name, v, f);
/** Moves one value's keyframe (seconds from the element's start) to another moment. */
export const moveStop = (name: string, t: number, to: number) => change({ name, t, to }, name);
/** Sets the curve into one value's keyframe. */
export const easeStop = (name: string, t: number, ease: unknown, f: Target | null = valueFocus()) => change({ name, t, ease }, name, undefined, f);
/** Takes one value's keyframe (seconds from the element's start) away. */
export const removeStop = (name: string, t: number) => change({ name, t, remove: true }, name);
/** Adds a keyframe to one value at a moment (seconds from the element's start), holding the value already there and
 * keeping its motion as it was (set_param split). */
export const splitAt = (name: string, t: number) => change({ name, t, split: true }, name);
/** Sets the same curve into several of one value's keyframes (seconds from the element's start), as one change; done
 * once the new keyframes are in params(). */
export const easeStops = (name: string, ts: number[], ease: unknown, f: Target | null = valueFocus()) => change({ name, ts, ease }, name, undefined, f);
/** Smooths the run of one value's keyframes from `from` to `to` (seconds from the element's start) into `count`
 * keyframes with fitted speed curves (set_param fit), as one change. */
export const fitKeys = (name: string, from: number, to: number, count: number, f: Target | null = valueFocus()) =>
  change({ name, fit: { from, to, count } }, name, undefined, f);
