// transform_elements on a TSX composition (compositions/<name>.tsx), as the transform box: each element moved by
// frame pixels, scaled, stretched along its own axes (scaleX, scaleY) and turned around a pivot (default its own
// anchor, so it stays where it is), at the moment shown. A value with keyframes gets one there; one without is set
// where it rests. Its x and y are frame pixels unless `spaces` gives the map from its space to the frame (a camera's at
// its depth). Or, as the preview's axis handles drag an element in depth (#2000), `shift` adds to its own x, y and z
// where they are written, and `rotate: { x, y, z }`, as its rotation rings turn it, to its own rotateX, rotateY and
// rotate. Given `base`, an element changed since that version (an undo, an agent, another device) is
// refused before anything is written. Part of the operation registry (DP6).
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { fpsOf, type TsxTree } from '../../core/tsx-tree.ts';
import { keyAt, valueOf } from '../../core/tsx-values.ts';
import { apply, invert, type Mat, type Pt } from '../../core/preview-boxes.ts';
import type { Context } from '../context.ts';
import { tsxProps } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { coded, refused } from '../../core/error-code.ts';
import * as history from '../history.ts';
import { parseTsx } from '../tsx-parse.ts';

type Point = { x: number; y: number };
const round = (n: number) => +n.toFixed(4);

/** The tree with `attr` of the element at `path` set to `value` at local time `t`: a keyframe when it has them. */
export function setAt(tree: TsxTree, path: string, attr: string, value: number, t: number): TsxTree {
  const f = findElement(tree, path);
  if ('why' in f) throw refused(f);
  const src = f.el.attrs[attr];
  const now = src === undefined ? null : valueOf(src, fpsOf(tree));
  if (now && now.kind !== 'number' && now.kind !== 'keys') throw new Error(`${f.el.id}'s ${attr} is worked out in the file: change it there`);
  const v = round(value);
  return ok(
    editTree(tree, { edit: 'attr', element: path, attr, value: now?.kind === 'keys' ? attrSource(keyAt(now.stops, round(t), v), now.frames) : attrSource(v) }),
  );
}

export async function tsxTransformElements(
  ctx: Context,
  rel: string,
  i: {
    elements: string[];
    at: number;
    move?: Point;
    scale?: number;
    stretch?: Partial<Point>;
    rotate?: number | { x?: number; y?: number; z?: number };
    pivot?: Point;
    anchor?: Point;
    spaces?: Record<string, number[]>;
    size?: unknown;
    shift?: { x?: number; y?: number; z?: number };
    each?: Record<string, { move?: Point; scale?: number; stretch?: Partial<Point>; rotate?: number; pivot?: Point }>;
    base?: string;
    own?: string[];
  },
) {
  if (i.anchor || i.size) throw new Error('anchor and size are not yet for a TSX composition');
  let tree = readTsx(ctx.project.dir, rel).tree;
  if (i.base) unchangedSince(ctx, rel, i.base, i.own, i.elements);
  if (i.shift || typeof i.rotate === 'object') eachAlone(i);
  if (i.shift) {
    if (i.move || i.scale !== undefined || i.stretch || i.rotate !== undefined || i.pivot)
      throw new Error('shift goes alone: move, scale, stretch, rotate and pivot are a change of their own');
    return addOwn(ctx, rel, tree, i.elements, i.at, { x: i.shift.x, y: i.shift.y, z: i.shift.z }, 'shift');
  }
  if (typeof i.rotate === 'object') {
    if (i.move || i.scale !== undefined || i.stretch || i.pivot)
      throw new Error('rotate by x, y and z goes alone: move, scale, stretch and pivot are a change of their own');
    return addOwn(ctx, rel, tree, i.elements, i.at, { rotateX: i.rotate.x, rotateY: i.rotate.y, rotate: i.rotate.z }, 'rotate');
  }
  for (const name of i.elements) {
    // its own change when `each` gives one (fitting each element to the frame), else the shared one
    const c = i.each?.[name] ?? (i as { move?: Point; scale?: number; stretch?: Partial<Point>; rotate?: number; pivot?: Point });
    const by = c.rotate;
    const turn = ((by ?? 0) * Math.PI) / 180;
    const k = c.scale ?? 1;
    const [kx, ky] = [c.stretch?.x ?? 1, c.stretch?.y ?? 1];
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw refused(w);
    const props = await tsxProps(ctx.project.dir, rel, f.el.id, i.at);
    if (!props || 'diagnostics' in props) throw new Error(`${rel} does not compile, or has no element ${f.el.id}`);
    const num = (n: string, d: number) => {
      const v = props.find((p) => p.name === n)?.value;
      return typeof v === 'number' ? v : d;
    };
    // move and pivot on the frame, in the space its x and y are in (a camera's at its depth)
    const space = i.spaces?.[f.el.id] as Mat | undefined;
    const back = space ? invert(space) : null;
    if (space && !back) throw new Error(`"${f.el.id}"'s space does not reach the frame (it is flattened to a line)`);
    const pivot: Pt | null = c.pivot ? (back ? apply(back, [c.pivot.x, c.pivot.y]) : [c.pivot.x, c.pivot.y]) : null;
    const move: Pt = c.move ? (back ? [back[0] * c.move.x + back[2] * c.move.y, back[1] * c.move.x + back[3] * c.move.y] : [c.move.x, c.move.y]) : [0, 0];
    let x = num('x', 0);
    let y = num('y', 0);
    if (pivot) {
      // its offset from the pivot stretched along its own axes, then turned and scaled
      const own = (num('rotate', 0) * Math.PI) / 180;
      const [cos, sin] = [Math.cos(own), Math.sin(own)];
      const [u, v] = [(x - pivot[0]) * cos + (y - pivot[1]) * sin, -(x - pivot[0]) * sin + (y - pivot[1]) * cos];
      const [dx, dy] = [kx * u * cos - ky * v * sin, kx * u * sin + ky * v * cos];
      x = pivot[0] + k * (dx * Math.cos(turn) - dy * Math.sin(turn));
      y = pivot[1] + k * (dx * Math.sin(turn) + dy * Math.cos(turn));
    }
    x += move[0];
    y += move[1];
    const at = i.at - w.start;
    const path = f.path.join('/');
    if (x !== num('x', 0)) tree = setAt(tree, path, 'x', x, at);
    if (y !== num('y', 0)) tree = setAt(tree, path, 'y', y, at);
    if (k !== 1) tree = setAt(tree, path, 'scale', num('scale', 1) * k, at);
    if (kx !== 1) tree = setAt(tree, path, 'scaleX', num('scaleX', 1) * kx, at);
    if (ky !== 1) tree = setAt(tree, path, 'scaleY', num('scaleY', 1) * ky, at);
    if (by) tree = setAt(tree, path, 'rotate', num('rotate', 0) + by, at);
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: i.elements };
}

/** `each` gives elements changes of their own on the frame: not with shift or rotate by x, y and z. */
function eachAlone(i: { each?: unknown }) {
  if (i.each) throw new Error('each is a change on the frame: shift and rotate by x, y and z are a change of their own');
}

/** Refused when any of `elements` was changed since `base` other than by the caller's `own` commits (its attributes
 * differ, or it was not there): the change was worked out on what was drawn then, so it would land on values it never saw
 * (formal/frame-gesture BaseKept). A second drag let go before the panel has read the first one's version names it in
 * `own`: what was drawn under the hand had it already. */
function unchangedSince(ctx: Context, rel: string, base: string, own: string[] | undefined, elements: string[]) {
  const at = (version: string): TsxTree => {
    try {
      return parseTsx(history.show(ctx.project, version, rel) as string);
    } catch {
      return { root: [] } as unknown as TsxTree;
    }
  };
  const attrs = (t: TsxTree, name: string) => {
    const f = findElement(t, name);
    return 'why' in f ? null : JSON.stringify(Object.entries(f.el.attrs).sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  for (const [from, to] of history.othersSince(ctx.project, base, own)) {
    const [then, now] = [at(from), at(to)];
    for (const name of elements) {
      const was = attrs(then, name);
      if (was === null || was !== attrs(now, name))
        throw coded('timeline/changed', {}, `"${name}" was changed since ${base} (by another device, an agent or an undo): nothing was written; drag it again`);
    }
  }
}

/** Each element's own values (x, y and z as the axis handles shift it; rotateX, rotateY and rotate as its rotation rings
 * turn it) added to by `by` at `at`: a value with keyframes gets one there, one without changes where it rests; one
 * worked out in the file (an expression, a link to another element) is refused, and nothing is written. Only what
 * changes is touched. */
async function addOwn(
  ctx: Context,
  rel: string,
  tree: TsxTree,
  elements: string[],
  at: number,
  by: Record<string, number | undefined>,
  what: 'shift' | 'rotate',
) {
  const attrs = Object.keys(by).filter((a) => Math.abs(by[a] ?? 0) > 1e-9);
  if (!attrs.length) throw new Error(what === 'shift' ? 'shift moves nothing: give x, y or z' : 'rotate turns nothing: give x, y or z');
  for (const name of elements) {
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    if (f.el.tag === 'Camera' || f.el.tag === 'Null')
      throw new Error(`"${f.el.id}" is a ${f.el.tag}: ${what === 'shift' ? 'move' : 'turn'} it with its own tools`);
    if (f.el.attrs.motionPath !== undefined) throw new Error(`"${f.el.id}" follows a path: ${what === 'shift' ? 'move' : 'turn'} the path instead`);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw refused(w);
    const props = await tsxProps(ctx.project.dir, rel, f.el.id, at);
    if (!props || 'diagnostics' in props) throw new Error(`${rel} does not compile, or has no element ${f.el.id}`);
    const path = f.path.join('/');
    for (const a of attrs) {
      const v = props.find((p) => p.name === a)?.value;
      const now = typeof v === 'number' ? v : 0;
      const next = round(now + by[a]!);
      if (next !== round(now)) tree = setAt(tree, path, a, next, at - w.start);
    }
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements };
}
