// Arranging the elements of a TSX composition (compositions/<name>.tsx) as tree edits of the file: move_element (order
// among siblings, or into a group), group_elements (siblings into a new <Group>, nothing on the frame changing) and
// ungroup_elements (a group's children back beside it, its start and length carried into theirs), and set_keyframe (a
// keyframe set at a moment, as set_param with t). Part of the operation registry (DP6).
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { freeId, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { edit } from './tsx-edit-elements.ts';
import { ok, tsxSetParam } from './tsx-elements.ts';
import { fpsOf, seconds } from './tsx-timeline.ts';
import { refused } from '../../core/error-code.ts';

const ID = /^[A-Za-z][\w-]*$/;

function found(tree: TsxTree, name: string) {
  const f = findElement(tree, name);
  if ('why' in f) throw refused(f);
  return f;
}

const children = (tree: TsxTree, path: string[]): TsxEl[] => (path.length ? found(tree, path.join('/')).el.children : tree.root);

export function tsxMoveElement(
  ctx: Context,
  rel: string,
  i: { element?: string; elements?: string[]; to?: 'front' | 'forward' | 'backward' | 'back'; into?: string },
) {
  if (!i.to && i.into === undefined) throw new Error('give to (front, forward, backward, back) or into');
  const ids = i.elements ?? (i.element !== undefined ? [i.element] : []);
  if (!ids.length) throw new Error('give element or elements');
  let tree = readTsx(ctx.project.dir, rel).tree;
  for (const id of ids) {
    if (i.into !== undefined) {
      const into = i.into === '' ? tree.root[0]!.id : found(tree, i.into).path.join('/');
      tree = ok(editTree(tree, { edit: 'move', element: found(tree, id).path.join('/'), to: into }));
    } else tree = edit(tree, { element: id, order: i.to });
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: ids, ...(i.to ? { to: i.to } : {}), ...(i.into !== undefined ? { into: i.into } : {}) };
}

/** Siblings into a new <Group> where the topmost of them was, keeping their order; the group has no time or place of its
 * own, so nothing on the frame changes. */
export function tsxGroupElements(ctx: Context, rel: string, i: { elements: string[]; name?: string }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const fs = i.elements.map((n) => found(tree, n));
  const parent = fs[0]!.path.slice(0, -1);
  if (parent.length === 0) throw new Error('the composition itself cannot be grouped');
  if (fs.some((f) => f.path.slice(0, -1).join('/') !== parent.join('/'))) throw new Error('group_elements groups elements side by side, in the same parent');
  const list = children(tree, parent);
  const order = fs.map((f) => list.findIndex((c) => c.id === f.el.id)).sort((a, b) => a - b);
  const id = i.name && ID.test(i.name) ? i.name : freeId('group', new Set(list.map((c) => c.id)));
  tree = ok(editTree(tree, { edit: 'add', parent: parent.join('/'), element: { tag: 'Group', id }, at: order.at(-1)! + 1 }));
  for (const k of order) tree = ok(editTree(tree, { edit: 'move', element: [...parent, list[k]!.id].join('/'), to: [...parent, id].join('/') }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { group: id, elements: order.map((k) => list[k]!.id) };
}

/** A group's children back where it was, in order. Refused for one whose row says something of them (off, muted). */
export function tsxUngroupElements(ctx: Context, rel: string, i: { group: string }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const g = found(tree, i.group);
  if (g.el.tag !== 'Group') throw new Error(`\`${i.group}\` is a <${g.el.tag}>, not a <Group>`);
  const own = Object.keys(g.el.attrs);
  if (own.length) throw new Error(`\`${i.group}\` sets ${own.join(', ')} for what it holds: take those away first`);
  const path = g.path.join('/');
  const parent = g.path.slice(0, -1);
  const at = children(tree, parent).findIndex((c) => c.id === g.el.id);
  const ids = g.el.children.map((c) => c.id);
  ids.forEach((id, k) => (tree = ok(editTree(tree, { edit: 'move', element: `${path}/${id}`, to: parent.join('/'), at: at + 1 + k }))));
  tree = ok(editTree(tree, { edit: 'delete', elements: [path] }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: ids };
}

/** set_keyframe on a TSX composition: the keyframe of prop at `at` (from the element's start) set to `to`. */
export function tsxSetKeyframe(
  ctx: Context,
  rel: string,
  i: { element: string; prop: string; to: unknown; at: number | string; ease?: string; from?: unknown; index?: number },
) {
  if (i.from !== undefined || i.index !== undefined) throw new Error("from and index are for a JSON composition's segments: give to and at, a keyframe each");
  const t = seconds(i.at, fpsOf(readTsx(ctx.project.dir, rel).tree));
  tsxSetParam(ctx, rel, { element: i.element, name: i.prop, value: i.to, t });
  if (i.ease) tsxSetParam(ctx, rel, { element: i.element, name: i.prop, t, ease: i.ease });
  return { element: i.element, prop: i.prop, at: t };
}
