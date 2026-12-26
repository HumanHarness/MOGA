// The timeline operations on a TSX composition (compositions/<name>.tsx): move_elements, trim_elements, split_element,
// delete_elements, move_keyframes, delete_keyframes and ease_keyframes, as tree edits of the file (core/tsx-time.ts,
// core/tsx-edits.ts) printed back canonically. Same inputs and answers as on a JSON composition. On a track composition
// (`timeline="tracks"`) ops/registry/tsx-tracks.ts takes them instead, with track, overwrite, insert and ripple; here, on
// a layer composition, those are refused. Part of the operation
// registry (DP6).
import { toFrames } from '../../core/core.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { timeEdit, windowOf, type TimeEdit } from '../../core/tsx-time.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { writeTsxTree, readTsx } from '../tsx-nodes.ts';
import { coded, refused } from '../../core/error-code.ts';
import { parseTsx } from '../tsx-parse.ts';
import { elementUnlocked } from '../../core/tsx-tracks.ts';
import { insideSource } from '../../core/tsx-source.ts';
import { compositionLength } from '../tsx-length.ts';
import * as history from '../history.ts';

type Time = number | string;
const TRACKS = 'is for track compositions: a TSX composition has a row per element';

export const fpsOf = (tree: TsxTree) => {
  const v = valueOf(tree.root[0]?.attrs.fps ?? '{30}');
  return v.kind === 'number' ? v.n : 30;
};
/** A time or a shift ("12f", -0.5) in seconds, snapped to a whole frame. */
export const seconds = (t: Time, fps: number) => Math.round(toFrames(t, fps) + 1e-9) / fps;

/** Edits made one after another on the file's tree, written once; refused whole with why. */
function apply(
  ctx: Context,
  rel: string,
  edits: (tree: TsxTree) => TimeEdit[] | ReturnType<typeof editTree>,
  check?: (before: TsxTree, after: TsxTree) => void,
): TsxTree {
  const { tree } = readTsx(ctx.project.dir, rel);
  const made = edits(tree);
  let next = tree;
  if (Array.isArray(made))
    for (const e of made) {
      const w = timeEdit(next, e);
      if (!w.ok) throw refused(w);
      next = w.tree;
    }
  else if (!made.ok) throw refused(made);
  else next = made.tree;
  check?.(tree, next);
  writeTsxTree(ctx.project.dir, rel, next);
  return next;
}

/** The element a name stands for, or its refusal. */
function found(tree: TsxTree, name: string): TsxEl {
  const f = findElement(tree, name);
  if ('why' in f) throw refused(f);
  return f.el;
}

/** Each element's window now, on the composition's clock. */
export function windows(tree: TsxTree, names: string[]): TimedElement[] {
  return names.map((n) => {
    const f = findElement(tree, n);
    if ('why' in f) throw refused(f);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw refused(w);
    // where its source shows from: a video's or a sound's offset into its file
    const from = valueOf(f.el.tag === 'Video' || f.el.tag === 'Audio' ? (f.el.attrs.offset ?? '') : '');
    return { element: f.el.id, start: +w.start.toFixed(6), end: +w.end.toFixed(6), ...(from.kind === 'number' ? { in: from.n } : {}) };
  });
}

type Key = { element: string; value: string; t: number };

/** The element and attribute a value names: `attr` of the element itself, or `node/attr` of a node inside it (a
 * layer's node, as the timeline shows its keyframes under the layer's row). */
export function nodeAttr(tree: TsxTree, element: string, value: string): { element: string; attr: string; el: TsxEl } {
  const cut = value.lastIndexOf('/');
  const f = findElement(tree, element);
  if ('why' in f) throw refused(f);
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
  new_track?: number;
  row?: string;
  overwrite?: boolean;
  insert?: boolean;
  ripple?: boolean;
  copy?: boolean;
  keys?: Key[];
  ease?: string | number[];
  base?: string;
  own?: string[];
};

export function tsxMoveElements(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; by: number }) {
  if (i.track !== undefined || i.new_track !== undefined || i.overwrite || i.insert || i.ripple)
    throw new Error(`track, new_track, overwrite, insert and ripple ${TRACKS}`);
  const tree = apply(ctx, rel, (t) => {
    for (const name of i.elements) elementUnlocked(found(t, name));
    const timed = timeEdit(t, { edit: 'move', elements: i.elements, by: i.by / fpsOf(t) });
    return i.row === undefined || !timed.ok ? timed : intoRow(timed.tree, i.elements, i.row);
  });
  return { elements: windows(tree, i.elements) };
}

/** One element into the row of another, as the JSON composition's move_elements does: it takes that element's place in
 * draw order, which moves that one over, so it lands above it when it came from below and below it when it came from
 * above. Both are the composition's own children, not inside a nested composition. */
function intoRow(tree: TsxTree, elements: string[], row: string) {
  const root = tree.root[0]!;
  const top = (name: string) => {
    const f = findElement(tree, name);
    return 'why' in f || f.path.length !== 2 ? null : f;
  };
  const el = elements.length === 1 ? top(elements[0]!) : null;
  const to = top(row);
  if (!el || !to) throw new Error('row moves one element of a layer composition into the row of another, neither inside a nested composition');
  // counted before this one is taken out: the place that element has now
  const at = root.children.findIndex((c) => c.id === to.el.id);
  return editTree(tree, { edit: 'move', element: el.path.join('/'), to: root.id, at });
}

export function tsxTrimElements(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; edge: 'head' | 'tail' }) {
  if (i.ripple) throw new Error(`ripple ${TRACKS}`);
  if ((i.by === undefined) === (i.to === undefined)) throw new Error('give by (how far) or to (where the edge goes), one of them');
  const edits = (t: TsxTree): TimeEdit[] => {
    const fps = fpsOf(t);
    for (const name of i.elements) elementUnlocked(found(t, name));
    if (i.by !== undefined) return [{ edit: 'trim', elements: i.elements, edge: i.edge, by: seconds(i.by, fps) }];
    // to: each element's edge goes to the same time
    const to = seconds(i.to!, fps);
    return i.elements.map((name) => {
      const f = findElement(t, name);
      if ('why' in f) throw refused(f);
      const w = windowOf(t, f.path);
      if ('why' in w) throw refused(w);
      return { edit: 'trim', elements: [name], edge: i.edge, by: to - (i.edge === 'head' ? w.start : w.end) };
    });
  };
  const tree = apply(ctx, rel, edits, (before, after) => {
    const paths = i.elements.flatMap((name) => {
      const f = findElement(before, name);
      return 'why' in f ? [] : [f.path];
    });
    insideSource(before, after, rel, paths, i.edge, compositionLength(ctx.project.dir));
  });
  return { elements: windows(tree, i.elements) };
}

// An edit worked out on the rows at `base` (a cut takes the layers the person picked, a trim or slip goes by an amount
// from where they had it) is refused once another changed this file since. Changes elsewhere leave its hash alone.
export function checkLayerBase(ctx: Context, rel: string, base?: string, own?: string[]) {
  if (!base) return;
  const file = (version: string) => history.get(ctx.project, version).tree[rel];
  if (history.othersSince(ctx.project, base, own).some(([from, to]) => file(from) !== file(to)))
    throw coded('timeline/changed', { composition: rel }, `${rel} was changed since ${base}: read it again and redo the change`);
}

export function tsxSplitElement(ctx: Context, rel: string, i: { element: string; at: Time; base?: string; own?: string[] }) {
  checkLayerBase(ctx, rel, i.base, i.own);
  const tree = apply(ctx, rel, (t) => {
    const f = findElement(t, i.element);
    if ('why' in f) throw refused(f);
    elementUnlocked(f.el);
    return [{ edit: 'split', element: f.path.join('/'), at: seconds(i.at, fpsOf(t)) }];
  });
  // the new element comes right after the one cut
  const f = findElement(tree, i.element);
  if ('why' in f) throw refused(f);
  const parent = f.path.slice(0, -1);
  const siblings = parent.length > 1 ? (findElement(tree, parent.join('/')) as { el: TsxEl }).el.children : tree.root[0]!.children;
  const next = siblings[siblings.findIndex((c) => c.id === f.path.at(-1)) + 1]!;
  const added = [...parent, next.id];
  return { elements: windows(tree, [f.path.join('/'), added.join('/')]), added: added.at(-1)! };
}

export function tsxDeleteElements(ctx: Context, rel: string, i: { elements: string[]; ripple?: boolean; cut?: boolean; base?: string; own?: string[] }) {
  if (i.ripple) throw new Error(`ripple ${TRACKS}`);
  checkLayerBase(ctx, rel, i.base, i.own);
  const ids: string[] = [];
  apply(ctx, rel, (t) => {
    const paths: string[] = [];
    for (const n of i.elements) {
      const f = findElement(t, n);
      if ('why' in f) throw refused(f);
      elementUnlocked(f.el);
      if (i.cut) {
        if (f.path.length !== 2) throw new Error(`"${n}" is inside another element: cut the layer`);
        const w = windowOf(t, f.path);
        if ('why' in w) throw refused(w);
      }
      ids.push(f.el.id);
      paths.push(f.path.join('/'));
    }
    return editTree(t, { edit: 'delete', elements: paths });
  });
  return { elements: ids, ...(i.cut ? { fromVersion: history.head(ctx.project)?.id ?? 'start' } : {}) };
}

export function tsxMoveKeyframes(ctx: Context, rel: string, i: { keys: Key[]; by: number; copy?: boolean }) {
  apply(ctx, rel, (t) => byValue(t, i.keys, (element, attr, at) => ({ edit: 'keys', element, attr, at, move: i.by / fpsOf(t), copy: i.copy })));
  return { keys: i.keys.length };
}

export function tsxDeleteKeyframes(ctx: Context, rel: string, i: { keys: Key[]; base?: string }) {
  apply(ctx, rel, (tree) => {
    // Resolve aliases before grouping so a node named both ways is edited only once.
    const resolve = (t: TsxTree) =>
      i.keys.map((k) => {
        const { element, attr, el } = nodeAttr(t, k.element, k.value);
        return { element, value: attr, t: k.t, source: el.attrs[attr], tag: el.tag };
      });
    const keys = resolve(tree);
    if (i.base !== undefined) {
      let unchanged = false;
      try {
        const before = parseTsx(history.show(ctx.project, i.base, rel) as string);
        unchanged = fpsOf(before) === fpsOf(tree) && JSON.stringify(resolve(before)) === JSON.stringify(keys);
      } catch {
        // The version or a selected node no longer resolves.
      }
      if (!unchanged) throw coded('timeline/changed', {}, `The selected keyframes changed since ${i.base}: select them again`);
    }
    return byValue(tree, keys, (element, attr, at) => ({ edit: 'keys', element, attr, at, remove: true }));
  });
  return { keys: i.keys.length };
}

export function tsxEaseKeyframes(ctx: Context, rel: string, i: { keys: Key[]; ease: string | number[] }) {
  apply(ctx, rel, (t) => byValue(t, i.keys, (element, attr, at) => ({ edit: 'keys', element, attr, at, ease: i.ease })));
  return { keys: i.keys.length };
}
