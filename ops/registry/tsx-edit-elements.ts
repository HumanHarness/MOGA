// edit_elements on a TSX composition (compositions/<name>.tsx), step 4 batch 2: per element its props (attributes,
// null takes one away), start and end on the composition's clock (written as start, from its parent's, and duration; a folder's
// move or trim the layers it holds),
// keyframes (per prop its stops, written as the attribute's keyframe list; null leaves the first stop's value at rest),
// order among its siblings, and name (its id: unique beside it), all in one change. What only a JSON element has (motion
// presets, into, space, card, a sequence's dur) and a script are refused, writing nothing; align and distribute measure
// the screen (ops/registry/tsx-align.ts). Part of the operation registry (DP6).
import { planMapping, protectDriven } from '../../core/tsx-mapping.ts';
import type { MappingInput } from '../../core/mapping-input.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { folderAt, isFolder, windowOf } from '../../core/tsx-time.ts';
import { resolvedSource } from '../../core/tsx-shared.ts';
import { timeSource, type TsxTree } from '../../core/tsx-tree.ts';
import { framesOf, textSource, valueOf, type Stop } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { fpsOf, seconds } from './tsx-timeline.ts';
import { arranged, type Arrange } from './tsx-align.ts';
import { refused } from '../../core/error-code.ts';

type Time = number | string;
type Key = { t: number; v: number | string | boolean; ease?: string | number[] };
export type TsxEditInput = {
  element: string;
  name?: string | null;
  props?: Record<string, unknown>;
  start?: Time;
  end?: Time;
  mapping?: MappingInput;
  keyframes?: Record<string, unknown>;
  order?: 'front' | 'forward' | 'backward' | 'back';
  [other: string]: unknown;
};
const ONLY_JSON = ['dur', 'motion', 'into', 'space', 'card'];

const round = (n: number) => +n.toFixed(4);

export function edit(tree: TsxTree, x: TsxEditInput): TsxTree {
  const odd = ONLY_JSON.filter((k) => x[k] !== undefined);
  if (odd.length) throw new Error(`${odd.join(', ')}: not for a TSX composition (${x.element})`);
  const f = findElement(tree, x.element);
  if ('why' in f) throw refused(f);
  const at = f.path.join('/');
  for (const attr of [...Object.keys(x.props ?? {}), ...Object.keys(x.keyframes ?? {})]) {
    if (attr === x.mapping?.attr) throw Error('Set a mapping or its value in one edit, not both');
    protectDriven(f.el.attrs[attr], attr);
  }
  if (x.mapping) {
    const p = planMapping(tree, at, x.mapping);
    tree = ok(editTree(tree, { edit: 'attr', element: at, attr: p.attr, value: p.value }));
  }
  for (const [attr, v] of Object.entries(x.props ?? {})) {
    if (v === null && !(attr in f.el.attrs)) continue;
    tree = ok(editTree(tree, { edit: 'attr', element: at, attr, value: v === null ? null : attrSource(v) }));
  }
  for (const [attr, keys] of Object.entries(x.keyframes ?? {}) as [string, Key[] | null][]) {
    const src = resolvedSource(tree, f.el.attrs[attr]);
    if (keys === null) {
      const now = src === undefined ? null : valueOf(src, fpsOf(tree));
      if (now?.kind === 'keys') tree = ok(editTree(tree, { edit: 'attr', element: at, attr, value: attrSource(now.stops[0]!.value) }));
      continue;
    }
    if (!keys.length) throw new Error(`keyframes.${attr} is empty: give its stops, or null to clear them`);
    const stops: Stop[] = keys.map((k) => ({ at: round(k.t), value: k.v, ...(k.ease !== undefined ? { ease: k.ease } : {}) })).sort((a, b) => a.at - b.at);
    tree = ok(editTree(tree, { edit: 'attr', element: at, attr, value: attrSource(stops, src === undefined ? undefined : framesOf(src, fpsOf(tree))) }));
  }
  if (x.start !== undefined || x.end !== undefined) {
    const timed = f.path.join('/');
    const w = windowOf(tree, f.path);
    if ('why' in w) throw refused(w);
    const fps = fpsOf(tree);
    const start = x.start !== undefined ? seconds(x.start, fps) : w.start;
    const end = x.end !== undefined ? seconds(x.end, fps) : w.end;
    if (end <= start) throw new Error(`${x.element} would end (${end} s) before it starts (${start} s)`);
    if (start < w.parentStart) throw new Error(`${x.element} cannot start (${start} s) before its parent (${w.parentStart} s)`);
    const el = f.el;
    const source = (attr: 'start' | 'duration', n: number) => timeSource(el, attr, n, fps, el.tag === 'Camera');
    if (isFolder(f.el)) tree = ok(folderAt(tree, f.path, start, end));
    else {
      tree = ok(editTree(tree, { edit: 'attr', element: timed, attr: 'start', value: source('start', start - w.parentStart) }));
      tree = ok(editTree(tree, { edit: 'attr', element: timed, attr: 'duration', value: source('duration', end - start) }));
    }
  }
  if (x.order) {
    const parent = f.path.slice(0, -1);
    const siblings =
      parent.length > 1 || f.path.length > 1 ? (findElement(tree, parent.join('/')) as { el: { children: { id: string }[] } }).el.children : tree.root;
    const k = siblings.findIndex((s) => s.id === f.el.id);
    const last = siblings.length - 1;
    // the last child is drawn on top: front is the end of the list
    const to = { front: last, forward: Math.min(last, k + 1), backward: Math.max(0, k - 1), back: 0 }[x.order];
    if (to !== k) tree = ok(editTree(tree, { edit: 'move', element: at, to: parent.join('/'), at: to }));
  }
  // what people call it, any text, beside its id, which stays (null or an empty name takes it away)
  if (x.name !== undefined) {
    const shown = (x.name ?? '').replace(/\s+/g, ' ').trim();
    const value = shown ? textSource(shown) : null;
    if (f.el.attrs.displayName !== (value ?? undefined)) tree = ok(editTree(tree, { edit: 'attr', element: at, attr: 'displayName', value }));
  }
  return tree;
}

export async function tsxEditElements(ctx: Context, rel: string, i: Arrange & { elements?: TsxEditInput[] }) {
  const each = i.elements ?? [];
  if (!each.length && !i.align && !i.distribute)
    throw new Error('give elements, align or distribute: elements: [{ element: "headline", props: { fontSize: 140 } }]');
  let tree = readTsx(ctx.project.dir, rel).tree;
  // align and distribute measure the file as it is; the elements listed apply after
  if (i.align || i.distribute) tree = await arranged(ctx, rel, tree, i);
  for (const x of each) tree = edit(tree, x);
  writeTsxTree(ctx.project.dir, rel, tree);
  return {
    elements: each.map((x) => ({
      element: x.name ?? x.element,
      ...(x.props ? { props: x.props as Record<string, never> } : {}),
    })),
  };
}
