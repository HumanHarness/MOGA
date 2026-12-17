// transform_elements on a TSX composition (compositions/<name>.tsx), as the transform box: each element moved by
// frame pixels, scaled, stretched along its own axes (scaleX, scaleY) and turned around a pivot (default its own
// anchor, so it stays where it is), at the moment shown. A value with keyframes gets one there; one without is set
// where it rests. Its x and y are frame pixels unless `spaces` gives the map from its space to the frame (a camera's at
// its depth). Part of the operation registry (DP6).
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { keyAt, valueOf } from '../../core/tsx-values.ts';
import { apply, invert, type Mat, type Pt } from '../../core/preview-boxes.ts';
import type { Context } from '../context.ts';
import { tsxProps } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { refused } from '../../core/error-code.ts';

type Point = { x: number; y: number };
const round = (n: number) => +n.toFixed(4);

/** The tree with `attr` of the element at `path` set to `value` at local time `t`: a keyframe when it has them. */
export function setAt(tree: TsxTree, path: string, attr: string, value: number, t: number): TsxTree {
  const f = findElement(tree, path);
  if ('why' in f) throw refused(f);
  const src = f.el.attrs[attr];
  const now = src === undefined ? null : valueOf(src);
  if (now && now.kind !== 'number' && now.kind !== 'keys') throw new Error(`${f.el.id}'s ${attr} is worked out in the file: change it there`);
  const v = round(value);
  return ok(editTree(tree, { edit: 'attr', element: path, attr, value: attrSource(now?.kind === 'keys' ? keyAt(now.stops, round(t), v) : v) }));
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
    rotate?: number;
    pivot?: Point;
    anchor?: Point;
    spaces?: Record<string, number[]>;
    size?: unknown;
  },
) {
  if (i.anchor || i.size) throw new Error('anchor and size are not yet for a TSX composition');
  let tree = readTsx(ctx.project.dir, rel).tree;
  const turn = ((i.rotate ?? 0) * Math.PI) / 180;
  const k = i.scale ?? 1;
  const [kx, ky] = [i.stretch?.x ?? 1, i.stretch?.y ?? 1];
  for (const name of i.elements) {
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
    const pivot: Pt | null = i.pivot ? (back ? apply(back, [i.pivot.x, i.pivot.y]) : [i.pivot.x, i.pivot.y]) : null;
    const move: Pt = i.move ? (back ? [back[0] * i.move.x + back[2] * i.move.y, back[1] * i.move.x + back[3] * i.move.y] : [i.move.x, i.move.y]) : [0, 0];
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
    if (i.rotate) tree = setAt(tree, path, 'rotate', num('rotate', 0) + i.rotate, at);
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: i.elements };
}
