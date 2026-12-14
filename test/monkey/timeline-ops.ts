// The timeline's own edits as the monkey makes them (docs/decisions/timeline.md): keyframes dragged, copied, pasted,
// deleted and eased on the keyframe rows, elements trimmed or split by whole frames, deleted, and the layer row's
// switches and group layers. Part of the catalogue (test/monkey/catalogue.ts), which lists these among its operations.
import { leftOut } from '../../core/layer-switches.ts';
import type { Doc, Layer } from '../../core/types.ts';
import { KINDS } from './domain.ts';
import { edit, endOf, inSequence, kindOf, length, own, pick, sec, type Operation, type Scope } from './catalogue.ts';

/** An element's keyframes on its transform as the timeline names them ({ element, value, t }): each segment's start,
 * and its end where it runs from one stop to the next, on whole frames as compile puts them (core/params.ts stopsOf):
 * at 2 fps a segment at 1.125 s starts at 1 s. Only the values it keys as its own (a nested composition sharing the
 * outer space has none of its placement), and none on an element a motion preset moves: the timeline leaves a value
 * a preset also moves out of its rows (core/params.ts elementParams), as it is a path's x and y. */
const TRANSFORM = ['x', 'y', 'scale', 'rotate', 'opacity'];
const onFrame = (t: number, fps: number) => +(Math.round(t * fps) / fps).toFixed(3);
/** Where a segment's stops fall: its start, and its end when it runs from one value to another. */
const stopsAt = (g: { at: number; dur?: unknown; from?: unknown }, fps: number) => {
  const at = onFrame(g.at, fps);
  const end = g.from !== undefined && typeof g.dur === 'number' ? onFrame(Math.max(at + g.dur, at + 1 / fps), fps) : undefined;
  return { at, end };
};
function placedKeys(e: Layer, fps: number): { element: string; value: string; t: number }[] {
  if (e.motion?.length) return [];
  const mine = new Set(own(e, (e as { path?: unknown }).path ? TRANSFORM.filter((p) => p !== 'x' && p !== 'y') : TRANSFORM, true));
  const out = new Map<string, { element: string; value: string; t: number }>();
  for (const g of e.anim ?? []) {
    if (!mine.has(g.prop) || typeof g.at !== 'number') continue;
    const { at, end } = stopsAt(g as { at: number }, fps);
    for (const t of end === undefined ? [at] : [at, end]) out.set(`${g.prop}@${t}`, { element: e.id, value: g.prop, t });
  }
  return [...out.values()];
}

/** A placed keyframe's value and ease, as its anim group holds them (at its start: from, at its end: to). */
function keyStop(e: Layer, k: { value: string; t: number }, fps: number): { v: unknown; ease?: unknown } | null {
  for (const g of e.anim ?? []) {
    if (g.prop !== k.value || typeof g.at !== 'number') continue;
    const { at, end } = stopsAt(g as { at: number }, fps);
    if (at === k.t && g.from !== undefined) return { v: g.from };
    if ((end ?? at) === k.t && g.to !== undefined) return { v: g.to, ...(g.ease !== undefined ? { ease: g.ease } : {}) };
  }
  return null;
}

/** Whether the layer switches leave out a composition nested inline that holds the element (off, or not solo while
 * another of its list is): compile leaves such a composition out whole, so the timeline edits nothing inside it and
 * the operations refuse (ops/registry/editing.ts paramTarget). */
function inLeftOut(d: Doc, e: Layer): boolean {
  const walk = (list: Layer[], out: boolean): boolean | undefined => {
    const gone = leftOut(list);
    for (const x of list) {
      if (x === e) return out;
      if (x.elements) {
        const r = walk(x.elements, out || gone(x));
        if (r !== undefined) return r;
      }
    }
    return undefined;
  };
  return !!walk((d.elements ?? []) as Layer[], false);
}

/** The trims trim_elements takes on this element: an edge (only the tail of a composition nested inline) and a whole number of frames that keep it at least a frame
 * long, inside the composition's clock, and showing what its source has (timeline.md §3, I1). */
const trims = (s: Scope, e: Layer): ['head' | 'tail', string][] => {
  const fps = Number(s.doc.meta!.fps);
  const start = sec(s, e.start),
    end = endOf(s, e);
  const rate = Number(e.props?.rate ?? 1),
    at = Number(e.props?.in ?? 0);
  const plays = e.type === 'composition' || e.type === 'video';
  const nested = e.type === 'composition' ? s.docs[e.props?.composition as string] : undefined;
  const has = nested && !e.props?.loop && !e.props?.hold ? sec({ ...s, doc: nested }, nested.meta!.duration) : Infinity;
  const out: ['head' | 'tail', string][] = [];
  for (const k of [-1, 1, 2]) {
    const d = k / fps;
    if (!e.elements && start + d >= 0 && start + d <= end - 1 / fps && (!plays || at + d * rate >= 0)) out.push(['head', `${k}f`]);
    if (end + d >= start + 1 / fps && (k < 0 || at + (end + d - start) * rate <= has + 1e-9)) out.push(['tail', `${k}f`]);
  }
  return out;
};

/** The frames split_element can cut this element at ("<n>f" on the composition's clock), strictly inside it and
 * leaving both parts at least a quarter second (the shortest the timing entries keep), for an element of the composition
 * itself (one inside a nested composition runs on that one's clock): none for a composition nested
 * inline or a part of a sequence, which it refuses. */
const cuts = (s: Scope, e: Layer): string[] => {
  if (e.elements || s.doc.sequence || !(s.doc.elements ?? []).includes(e)) return [];
  const fps = Number(s.doc.meta!.fps);
  const from = Math.round(sec(s, e.start) * fps),
    to = Math.round(endOf(s, e) * fps);
  const least = Math.ceil(0.25 * fps);
  if (to - from < 2 * least) return [];
  return [...new Set([from + least, Math.round((from + to) / 2)])].map((f) => `${f}f`);
};

// ------------------------------------------------------------------ compositions
export const TIMELINE: readonly Operation[] = [
  {
    category: 'timing',
    name: 'move',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const shift = pick(r, [-0.5, -0.25, 0.25, 0.5]);
      // half the time as the timeline drags it (move_elements, whole frames), in a layer composition where nothing
      // stands in its way
      const by = Math.round(shift * Number(s.doc.meta!.fps));
      if (!s.doc.timeline && !e!.locked && !inSequence(s.doc, e!) && sec(s, e!.start) + shift >= 0 && typeof e!.start !== 'string' && r() < 0.5)
        return { op: 'move_elements', input: { composition: s.name, elements: [e!.id], by } };
      const start = Math.max(0, sec(s, e!.start) + shift);
      const end = Math.min(length(s), endOf(s, e!) + (start - sec(s, e!.start)));
      return edit(s, e!, { start, end: Math.max(start + 0.25, end) });
    },
  },
  {
    category: 'timing',
    name: 'trim-start',
    on: KINDS,
    enabled: (_, e) => !!e,
    // As the Studio trims (studio/features/crop-trim.tsx saveTrim): a nested composition's or a video's `in` moves by
    // as much.
    make: (s, e, r) => {
      const end = endOf(s, e!);
      const start = Math.max(0, Math.min(end - 0.25, sec(s, e!.start) + pick(r, [-0.25, 0.25, 0.5])));
      const change: Record<string, unknown> = { start };
      if (kindOf(e!) === 'composition' || e!.type === 'video') {
        const rate = Number(e!.props?.rate ?? 1);
        change.props = { in: Math.max(0, Number(e!.props?.in ?? 0) + (start - sec(s, e!.start)) * rate) };
      }
      return edit(s, e!, change);
    },
  },
  {
    category: 'timing',
    name: 'trim-end',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const end = endOf(s, e!);
      return edit(s, e!, { end: Math.min(length(s), Math.max(sec(s, e!.start) + 0.25, end + pick(r, [-0.5, -0.25, 0.25]))) });
    },
  },
  {
    category: 'keyframe',
    name: 'key-move',
    on: KINDS,
    enabled: (s, e) => !!e && !e.locked && !inLeftOut(s.doc, e) && placedKeys(e, Number(s.doc.meta!.fps)).length > 0,
    // Keyframes dragged on the timeline's keyframe rows (move_keyframes, now and then copy, or paste): one by a few frames either
    // way, never onto another of its value or earlier to before the element's start (which the operation refuses).
    make: (s, e, r) => {
      const k = pick(r, placedKeys(e!, Number(s.doc.meta!.fps)));
      const fps = s.doc.meta?.fps ?? 30;
      const others = placedKeys(e!, Number(s.doc.meta!.fps))
        .filter((o) => o.value === k.value && o.t !== k.t)
        .map((o) => Math.round(o.t * fps));
      // a segment to a value with no length of its own (a spring) ends where its curve settles, a stop placedKeys
      // cannot see: its start moves only earlier
      const open = (e!.anim ?? []).some((g) => g.prop === k.value && g.from === undefined && typeof g.dur !== 'number' && onFrame(Number(g.at), fps) === k.t);
      const ok = [-3, -1, 1, 2, 5].filter(
        (by) => (by > 0 || Math.round(k.t * fps) + by >= 0) && !(open && by > 0) && !others.includes(Math.round(k.t * fps) + by),
      );
      // now and then copied instead (Alt+drag): the one dragged from stays, so by 0 would land on it; or copied and
      // pasted that many frames over (paste_keyframes), its value and ease with it, over any keyframe there
      const how = pick(r, ['move', 'paste', 'copy'] as const);
      const by = ok.length ? pick(r, ok) : 1;
      // (pasted only in the composition's own elements: `at` is on its clock)
      if (how === 'paste' && (s.doc.elements ?? []).includes(e!)) {
        const stop = keyStop(e!, k, fps);
        const at = sec(s, e!.start) + (Math.round(k.t * fps) + Math.abs(by)) / fps;
        if (stop) return { op: 'paste_keyframes', input: { composition: s.name, keys: [{ ...k, t: 0, ...stop }], at } };
      }
      return { op: 'move_keyframes', input: { composition: s.name, keys: [k], by, ...(how === 'copy' ? { copy: true } : {}) } };
    },
  },
  {
    category: 'keyframe',
    name: 'key-delete',
    on: KINDS,
    enabled: (s, e) => !!e && !e.locked && !inLeftOut(s.doc, e) && placedKeys(e, Number(s.doc.meta!.fps)).length > 0,
    make: (s, e, r) => ({ op: 'delete_keyframes', input: { composition: s.name, keys: [pick(r, placedKeys(e!, Number(s.doc.meta!.fps)))] } }),
  },
  {
    category: 'keyframe',
    name: 'key-ease',
    on: KINDS,
    enabled: (s, e) => !!e && !e.locked && !inLeftOut(s.doc, e) && placedKeys(e, Number(s.doc.meta!.fps)).length > 0,
    // the timeline's floating toolbar over picked keyframes (ease_keyframes): one of its eases
    make: (s, e, r) => ({
      op: 'ease_keyframes',
      input: {
        composition: s.name,
        keys: [pick(r, placedKeys(e!, Number(s.doc.meta!.fps)))],
        ease: pick(r, ['linear', [0.2, 0, 0, 1], [0.3, 0, 1, 1], '{md.sys.motion.spring.standard.spatial.default}']),
      },
    }),
  },
  {
    category: 'timing',
    name: 'trim',
    on: KINDS,
    enabled: (s, e) => !!e && !e.locked && !inLeftOut(s.doc, e) && !inSequence(s.doc, e) && (trims(s, e).length > 0 || cuts(s, e).length > 0),
    // As the timeline trims (trim_elements, docs/decisions/timeline.md §5): a whole number of frames, so it is exact at
    // any of the fixture's frame rates. Or, as B splits at the playhead (split_element), cut at a frame inside it.
    make: (s, e, r) => {
      // now and then it goes instead (delete_elements), while the composition keeps a few others
      if ((s.doc.elements ?? []).length > 3 && r() < 0.08) return { op: 'delete_elements', input: { composition: s.name, elements: [e!.id] } };
      const at = cuts(s, e!);
      if (at.length && (r() < 0.25 || !trims(s, e!).length)) return { op: 'split_element', input: { composition: s.name, element: e!.id, at: pick(r, at) } };
      const [edge, by] = pick(r, trims(s, e!));
      return { op: 'trim_elements', input: { composition: s.name, elements: [e!.id], edge, by } };
    },
  },
  {
    category: 'property',
    name: 'layer-switch',
    on: KINDS,
    enabled: (s, e) => !!e && !s.doc.timeline,
    // The timeline's layer row switches and label colour (set_layers, docs/decisions/timeline.md#row-header): each
    // turned to what it is not, so a step always changes something; off and solo change which frames show what. And its
    // group layer (#group-layer): a layer of the composition alone in a new one, or its group taken away; neither changes
    // a frame, and later moves, pastes and restacks must keep the members side by side (I9).
    make: (s, e, r) => {
      const k = pick(r, ['off', 'solo', 'muted', 'locked', 'label', 'group'] as const);
      if (k === 'group') {
        const top = s.doc.elements!;
        const g = e!.layer_group;
        if (g !== undefined && !top.some((x) => x.layer_group === g && x.locked)) return { op: 'ungroup_elements', input: { composition: s.name, group: g } };
        if (g === undefined && top.includes(e!) && !e!.locked) return { op: 'group_elements', input: { composition: s.name, elements: [e!.id] } };
      }
      const value = k === 'label' || k === 'group' ? (e!.label ? null : pick(r, ['teal', 'red', 'amber'])) : !e![k];
      return { op: 'set_layers', input: { composition: s.name, elements: [e!.id], [k === 'group' ? 'label' : k]: value } };
    },
  },
];
