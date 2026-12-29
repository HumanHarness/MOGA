// align and distribute of edit_elements on a TSX composition: the boxes measured on screen at t by the engine's
// compiler (ops/tsx-compile.ts), as on a JSON composition, and each move added to the element's x and y (every stop
// of a keyframed one). A move is in frame pixels, so it lands where measured when the parents neither scale nor turn.
// Part of the operation registry (DP6).
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { tsxBoxesAt } from '../tsx-compile.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { fpsOf, seconds } from './tsx-timeline.ts';
import { refused } from '../../core/error-code.ts';

type Unit = string | string[];
type Box = { x: number; y: number; w: number; h: number };
export type Arrange = {
  align?: { elements: Unit[]; edge: string; to?: string } | { elements: Unit[]; edge: string; to?: string }[];
  distribute?: { elements: Unit[]; axis: string; gap?: number } | { elements: Unit[]; axis: string; gap?: number }[];
  t?: number | string;
};

/** The moves align and distribute make, by element, in frame pixels. */
async function moves(ctx: Context, rel: string, tree: TsxTree, i: Arrange) {
  const aligns = [i.align ?? []].flat();
  const distributes = [i.distribute ?? []].flat();
  const ids = [...aligns, ...distributes].flatMap((x) => x.elements.flat());
  const first = findElement(tree, ids[0]!);
  const w = 'why' in first ? first : windowOf(tree, first.path);
  const t = i.t !== undefined ? seconds(i.t, fpsOf(tree)) : 'why' in w ? 0 : +((w.start + w.end) / 2).toFixed(3);
  const got = await tsxBoxesAt(ctx.project.dir, rel, [t]);
  if ('diagnostics' in got) throw new Error(`${rel} does not compile`);
  const frame = got.frames[0]!.filter((b) => b.visible);
  const root = tree.root[0]!;
  const size = (a: string) => {
    const v = valueOf(root.attrs[a] ?? '{0}');
    return v.kind === 'number' ? v.n : 0;
  };
  const [W, H] = [size('width'), size('height')];
  const boxOf = (u: Unit): Box => {
    const bs = [u].flat().map((id) => {
      const b = frame.find((x) => x.id === id);
      if (!b) throw new Error(`"${id}" is not on screen at ${t} s: give t when it shows`);
      const xs = b.quad.map((q) => q[0]);
      const ys = b.quad.map((q) => q[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
    });
    const x = Math.min(...bs.map((b) => b.x));
    const y = Math.min(...bs.map((b) => b.y));
    return { x, y, w: Math.max(...bs.map((b) => b.r)) - x, h: Math.max(...bs.map((b) => b.b)) - y };
  };
  const out = new Map<string, { x: number; y: number }>();
  const shift = (u: Unit, d: { x?: number; y?: number }) => {
    for (const id of [u].flat()) {
      const m = out.get(id) ?? { x: 0, y: 0 };
      out.set(id, { x: m.x + (d.x ?? 0), y: m.y + (d.y ?? 0) });
    }
  };
  for (const al of aligns) {
    const bs = al.elements.map(boxOf);
    const to = al.to ?? 'frame';
    const ref =
      to === 'frame'
        ? { x: 0, y: 0, w: W, h: H }
        : to === 'safe'
          ? { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 }
          : to === 'selection'
            ? boxOf(al.elements.flat())
            : boxOf(to);
    al.elements.forEach((u, k) => {
      const b = bs[k]!;
      const d = {
        left: { x: ref.x - b.x },
        right: { x: ref.x + ref.w - (b.x + b.w) },
        center: { x: ref.x + ref.w / 2 - (b.x + b.w / 2) },
        top: { y: ref.y - b.y },
        bottom: { y: ref.y + ref.h - (b.y + b.h) },
        middle: { y: ref.y + ref.h / 2 - (b.y + b.h / 2) },
      }[al.edge];
      if (!d) throw new Error(`edge is left, center, right, top, middle or bottom, not ${al.edge}`);
      shift(u, d);
    });
  }
  for (const di of distributes) {
    if (di.elements.length < 3 && di.gap === undefined) throw new Error('distribute needs three or more, or a gap');
    const h = di.axis === 'horizontal';
    const pos = (b: Box) => (h ? b.x : b.y);
    const len = (b: Box) => (h ? b.w : b.h);
    const row = di.elements.map((u) => ({ u, b: boxOf(u) })).sort((a, b) => pos(a.b) - pos(b.b));
    const span = pos(row.at(-1)!.b) + len(row.at(-1)!.b) - pos(row[0]!.b);
    const gap = di.gap ?? (span - row.reduce((a, r) => a + len(r.b), 0)) / (row.length - 1);
    let at = pos(row[0]!.b);
    for (const r of row) {
      shift(r.u, h ? { x: at - r.b.x } : { y: at - r.b.y });
      at += len(r.b) + gap;
    }
  }
  return out;
}

/** The tree with align and distribute applied: each element's x and y (or every stop of them) moved. */
export async function arranged(ctx: Context, rel: string, tree: TsxTree, i: Arrange): Promise<TsxTree> {
  for (const [id, d] of await moves(ctx, rel, tree, i)) {
    const f = findElement(tree, id);
    if ('why' in f) throw refused(f);
    for (const [attr, by] of [['x', d.x] as const, ['y', d.y] as const]) {
      if (!Math.round(by)) continue;
      const v = valueOf(f.el.attrs[attr] ?? '{0}', fpsOf(tree));
      const src =
        v.kind === 'number'
          ? attrSource(Math.round(v.n + by))
          : v.kind === 'keys' && v.numeric
            ? attrSource(
                v.stops.map((s) => ({ ...s, value: Math.round((s.value as number) + by) })),
                v.frames,
              )
            : null;
      if (src === null) throw new Error(`${id}'s ${attr} is not a number: move it in the file`);
      tree = ok(editTree(tree, { edit: 'attr', element: f.path.join('/'), attr, value: src }));
    }
  }
  return tree;
}
