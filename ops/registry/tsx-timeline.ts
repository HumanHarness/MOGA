// The timeline operations on a TSX composition (compositions/<name>.tsx): move_elements, trim_elements, split_element,
// delete_elements, move_keyframes, delete_keyframes and ease_keyframes, as tree edits of the file (core/tsx-time.ts,
// core/tsx-edits.ts) printed back canonically. Same inputs and answers as on a JSON composition; what only a track
// composition has (tracks, overwrite, insert, ripple) is refused, as a TSX composition is a layer composition. Part of
// the operation registry (DP6).
import { toFrames } from '../../core/core.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { isClock, timeEdit, windowOf, type TimeEdit } from '../../core/tsx-time.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { writeTsxTree, readTsx } from '../tsx-nodes.ts';

type Time = number | string;
const TRACKS = 'is for track compositions: a TSX composition has a row per element';

export const fpsOf = (tree: TsxTree) => {
  const v = valueOf(tree.root[0]?.attrs.fps ?? '{30}');
  return v.kind === 'number' ? v.n : 30;
};
/** A time or a shift ("12f", -0.5) in seconds, snapped to a whole frame. */
export const seconds = (t: Time, fps: number) => Math.round(toFrames(t, fps) + 1e-9) / fps;

/** Edits made one after another on the file's tree, written once; refused whole with why. */
function apply(ctx: Context, rel: string, edits: (tree: TsxTree) => TimeEdit[] | ReturnType<typeof editTree>): TsxTree {
  const { tree } = readTsx(ctx.project.dir, rel);
  const made = edits(tree);
  let next = tree;
  if (Array.isArray(made))
    for (const e of made) {
      const w = timeEdit(next, e);
      if (!w.ok) throw new Error(w.why);
      next = w.tree;
    }
  else if (!made.ok) throw new Error(made.why);
  else next = made.tree;
  writeTsxTree(ctx.project.dir, rel, next);
  return next;
}

/** Each element's window now, on the composition's clock. */
function windows(tree: TsxTree, names: string[]): TimedElement[] {
  return names.map((n) => {
    // a path to an element now held by a clock group for its time goes through it
    const parts = n.split('/');
    const clocked = [...parts.slice(0, -1), `${parts.at(-1)}@time`, parts.at(-1)!].join('/');
    const f = parts.length > 1 && 'why' in findElement(tree, n) ? findElement(tree, clocked) : findElement(tree, n);
    if ('why' in f) throw new Error(f.why);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw new Error(w.why);
    // where its source shows from: a video's or a sound's offset into its file
    const from = valueOf(f.el.attrs.in ?? (f.el.tag === 'Video' || f.el.tag === 'Audio' ? (f.el.attrs.offset ?? '') : ''));
    return { element: f.el.id, start: +w.start.toFixed(6), end: +w.end.toFixed(6), ...(from.kind === 'number' ? { in: from.n } : {}) };
  });
}

type Key = { element: string; value: string; t: number };

/** The element and attribute a value names: `attr` of the element itself, or `node/attr` of a node inside it (a
 * layer's node, as the timeline shows its keyframes under the layer's row). */
export function nodeAttr(tree: TsxTree, element: string, value: string): { element: string; attr: string; el: TsxEl } {
  const cut = value.lastIndexOf('/');
  const f = findElement(tree, element);
  if ('why' in f) throw new Error(f.why);
  if (cut < 0) return { element: f.path.join('/'), attr: value, el: f.el };
  const n = findElement(tree, [...f.path, value.slice(0, cut)].join('/'));
  if ('why' in n) throw new Error(`${element} has no node \`${value.slice(0, cut)}\``);
  return { element: n.path.join('/'), attr: value.slice(cut + 1), el: n.el };
}

/** The keyframes named, by element and value, as one edit each. */
function byValue(tree: TsxTree, keys: Key[], make: (element: string, attr: string, at: number[]) => TimeEdit): TimeEdit[] {
  const groups = new Map<string, Key[]>();
  for (const k of keys) groups.set(`${k.element}\n${k.value}`, [...(groups.get(`${k.element}\n${k.value}`) ?? []), k]);
  return [...groups.values()].map((ks) => {
    const { element, attr } = nodeAttr(tree, ks[0]!.element, ks[0]!.value);
    return make(
      element,
      attr,
      ks.map((k) => k.t),
    );
  });
}

export type TsxTimelineInput = {
  elements?: string[];
  element?: string;
  by?: Time;
  to?: Time;
  at?: Time;
  edge?: 'head' | 'tail';
  track?: string;
  row?: string;
  overwrite?: boolean;
  insert?: boolean;
  ripple?: boolean;
  copy?: boolean;
  keys?: Key[];
  ease?: string | number[];
};

export function tsxMoveElements(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; by: number }) {
  if (i.track !== undefined || i.overwrite || i.insert) throw new Error(`track, overwrite and insert ${TRACKS}`);
  if (i.row !== undefined) throw new Error('row is not yet for a TSX composition: move it under another parent with edit_tsx');
  const tree = apply(ctx, rel, (t) => [{ edit: 'move', elements: i.elements, by: i.by / fpsOf(t) }]);
  return { elements: windows(tree, i.elements) };
}

export function tsxTrimElements(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; edge: 'head' | 'tail' }) {
  if (i.ripple) throw new Error(`ripple ${TRACKS}`);
  if ((i.by === undefined) === (i.to === undefined)) throw new Error('give by (how far) or to (where the edge goes), one of them');
  const tree = apply(ctx, rel, (t) => {
    const fps = fpsOf(t);
    if (i.by !== undefined) return [{ edit: 'trim', elements: i.elements, edge: i.edge, by: seconds(i.by, fps) }];
    // to: each element's edge goes to the same time
    const to = seconds(i.to!, fps);
    return i.elements.map((name) => {
      const f = findElement(t, name);
      if ('why' in f) throw new Error(f.why);
      const w = windowOf(t, f.path);
      if ('why' in w) throw new Error(w.why);
      return { edit: 'trim' as const, elements: [name], edge: i.edge, by: to - (i.edge === 'head' ? w.start : w.end) };
    });
  });
  return { elements: windows(tree, i.elements) };
}

export function tsxSplitElement(ctx: Context, rel: string, i: { element: string; at: Time }) {
  const tree = apply(ctx, rel, (t) => {
    const f = findElement(t, i.element);
    if ('why' in f) throw new Error(f.why);
    return [{ edit: 'split', element: f.path.join('/'), at: seconds(i.at, fpsOf(t)) }];
  });
  // the new element comes right after the one cut; one timed by a clock group is the copy's element
  const f = findElement(tree, i.element);
  if ('why' in f) throw new Error(f.why);
  const up = f.path.slice(0, -1);
  const holder = up.length > 1 ? findElement(tree, up.join('/')) : null;
  const clock = holder && !('why' in holder) && isClock(holder.el);
  const cut = clock ? up : f.path;
  const parent = cut.slice(0, -1);
  const siblings = parent.length > 1 ? (findElement(tree, parent.join('/')) as { el: TsxEl }).el.children : tree.root[0]!.children;
  const next = siblings[siblings.findIndex((c) => c.id === cut.at(-1)) + 1]!;
  const added = clock ? [...parent, next.id, next.children[0]!.id] : [...parent, next.id];
  return { elements: windows(tree, [f.path.join('/'), added.join('/')]), added: added.at(-1)! };
}

export function tsxDeleteElements(ctx: Context, rel: string, i: { elements: string[]; ripple?: boolean }) {
  if (i.ripple) throw new Error(`ripple ${TRACKS}`);
  const ids: string[] = [];
  apply(ctx, rel, (t) => {
    const paths: string[] = [];
    for (const n of i.elements) {
      const f = findElement(t, n);
      if ('why' in f) throw new Error(f.why);
      ids.push(f.el.id);
      // an element held by a clock group for its time goes with it
      const up = f.path.slice(0, -1);
      const holder = up.length > 1 ? findElement(t, up.join('/')) : null;
      paths.push((holder && !('why' in holder) && isClock(holder.el) ? up : f.path).join('/'));
    }
    return editTree(t, { edit: 'delete', elements: paths });
  });
  return { elements: ids };
}

export function tsxMoveKeyframes(ctx: Context, rel: string, i: { keys: Key[]; by: number; copy?: boolean }) {
  if (i.copy) throw new Error('copy is not yet for a TSX composition: paste_keyframes is coming');
  apply(ctx, rel, (t) => byValue(t, i.keys, (element, attr, at) => ({ edit: 'keys', element, attr, at, move: i.by / fpsOf(t) })));
  return { keys: i.keys.length };
}

export function tsxDeleteKeyframes(ctx: Context, rel: string, i: { keys: Key[] }) {
  apply(ctx, rel, (t) => byValue(t, i.keys, (element, attr, at) => ({ edit: 'keys', element, attr, at, remove: true })));
  return { keys: i.keys.length };
}

export function tsxEaseKeyframes(ctx: Context, rel: string, i: { keys: Key[]; ease: string | number[] }) {
  apply(ctx, rel, (t) => byValue(t, i.keys, (element, attr, at) => ({ edit: 'keys', element, attr, at, ease: i.ease })));
  return { keys: i.keys.length };
}
