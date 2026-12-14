// Laying out a layer's graph again (L; graph-view.md "How the graph looks and is handled"). A layout never moves a box
// into or out of a group: each group's boxes are laid out inside it first, and the group is fitted round them; then
// each group is one block, laid out with the boxes outside groups, a column per step of what feeds what. With a group
// picked only its inside is laid out; with boxes picked, only those. Pure: graph-view.tsx writes what it answers with
// one place_nodes.
import type { Frame } from '../../core/node-places.ts';
import { BOX_W, boxHeight, type Box, type Wire } from './graph-model.ts';

type At = { x: number; y: number };
export type Laid = { at: Record<string, At>; frames: Frame[] };

/** Space between columns, between boxes in a column, and round the boxes inside a group. */
const COL_GAP = 56;
const ROW_GAP = 24;
const PAD = 20;

/** The boxes a group holds: those its `<Section>` names (`of`), or, for a frame given no `of`, those whose top left is
 * inside it; each in the first group that holds it. */
export function members(boxes: Box[], frames: GF[]): Map<string, string> {
  const of = new Map<string, string>();
  for (const f of frames)
    for (const b of boxes)
      if (!of.has(b.id) && (f.of ? f.of.includes(b.id) : b.x >= f.x && b.y >= f.y && b.x < f.x + f.w && b.y < f.y + f.h)) of.set(b.id, f.id);
  return of;
}
/** A group as laid out: where it sits and how big, and what its `<Section>` names, when it has one. */
type GF = Frame & { of?: string[] };

type Block = { id: string; w: number; h: number; y: number };

/** Blocks in columns by how many steps feed them (`feeds` says which block feeds which), top to bottom in the order
 * they stood, from `at`: each block's new top left. */
function columns(blocks: Block[], feeds: [string, string][], at: At): Map<string, At> {
  const ids = new Set(blocks.map((b) => b.id));
  const depth = new Map<string, number>();
  const d = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    depth.set(id, 0);
    const v = Math.max(0, ...feeds.filter(([a, b]) => b === id && a !== id && ids.has(a)).map(([a]) => d(a) + 1));
    depth.set(id, v);
    return v;
  };
  for (const b of blocks) d(b.id);
  const cols = new Map<number, Block[]>();
  for (const b of blocks) cols.set(depth.get(b.id)!, [...(cols.get(depth.get(b.id)!) ?? []), b]);
  const out = new Map<string, At>();
  let x = at.x;
  for (const k of [...cols.keys()].sort((a, b) => a - b)) {
    let y = at.y;
    let w = 0;
    for (const b of cols.get(k)!.sort((a, c) => a.y - c.y)) {
      out.set(b.id, { x, y });
      y += b.h + ROW_GAP;
      w = Math.max(w, b.w);
    }
    x += w + COL_GAP;
  }
  return out;
}

const edges = (wires: Wire[]) => wires.filter((w) => !w.through).map((w) => [w.from, w.to] as [string, string]);
const topLeft = (xs: { x: number; y: number }[]) => ({ x: Math.min(...xs.map((b) => b.x)), y: Math.min(...xs.map((b) => b.y)) });

/** The inside of one group laid out from its top left, and the group fitted round it. */
function layOutGroup(f: GF, inner: Box[], wires: Wire[], at: Record<string, At>): Frame {
  if (!inner.length) return f;
  const placed = columns(
    inner.map((b) => ({ id: b.id, w: BOX_W, h: boxHeight(b), y: b.y })),
    edges(wires),
    { x: f.x + PAD, y: f.y + PAD },
  );
  for (const [id, xy] of placed) at[id] = xy;
  const right = Math.max(...inner.map((b) => at[b.id]!.x + BOX_W));
  const bottom = Math.max(...inner.map((b) => at[b.id]!.y + boxHeight(b)));
  return { ...f, w: right - f.x + PAD, h: bottom - f.y + PAD };
}

/** Where every box and group goes. `picked`: a group's id (only its inside), node ids (only those), or null (all). */
export function layOut(boxes: Box[], wires: Wire[], frames: GF[], picked: { frame: string } | { nodes: string[] } | null): Laid {
  const at: Record<string, At> = {};
  const of = members(boxes, frames);
  if (picked && 'frame' in picked) {
    const f = frames.find((x) => x.id === picked.frame);
    if (!f) return { at, frames: [] };
    return {
      at,
      frames: [
        layOutGroup(
          f,
          boxes.filter((b) => of.get(b.id) === f.id),
          wires,
          at,
        ),
      ],
    };
  }
  if (picked && picked.nodes.length) {
    const some = boxes.filter((b) => picked.nodes.includes(b.id));
    const placed = columns(
      some.map((b) => ({ id: b.id, w: BOX_W, h: boxHeight(b), y: b.y })),
      edges(wires),
      topLeft(some),
    );
    for (const [id, xy] of placed) at[id] = xy;
    return { at, frames: [] };
  }
  // each group's inside first, then the groups as blocks among the boxes outside them
  const fitted = frames.map((f) =>
    layOutGroup(
      f,
      boxes.filter((b) => of.get(b.id) === f.id),
      wires,
      at,
    ),
  );
  const block = (id: string) => (of.has(id) ? `frame:${of.get(id)}` : id);
  const blocks: Block[] = [
    ...fitted.map((f) => ({ id: `frame:${f.id}`, w: f.w, h: f.h, y: f.y })),
    ...boxes.filter((b) => !of.has(b.id)).map((b) => ({ id: b.id, w: BOX_W, h: boxHeight(b), y: b.y })),
  ];
  if (!blocks.length) return { at, frames: fitted };
  const start = topLeft([...fitted, ...boxes.filter((b) => !of.has(b.id))]);
  const placed = columns(
    blocks,
    edges(wires).map(([a, b]) => [block(a), block(b)] as [string, string]),
    start,
  );
  const out = fitted.map((f) => {
    const to = placed.get(`frame:${f.id}`)!;
    for (const b of boxes) if (of.get(b.id) === f.id) at[b.id] = { x: at[b.id]!.x + to.x - f.x, y: at[b.id]!.y + to.y - f.y };
    return { ...f, x: to.x, y: to.y };
  });
  for (const b of boxes) if (!of.has(b.id)) at[b.id] = placed.get(b.id)!;
  return { at, frames: out };
}

type XY = { x: number; y: number };
/** Whether segments ab and cd cross (touching counts; lying along each other does not). */
const cross = (a: XY, b: XY, c: XY, d: XY) => {
  const s = (p: XY, q: XY, r: XY) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const [s1, s2, s3, s4] = [s(a, b, c), s(a, b, d), s(c, d, a), s(c, d, b)];
  return s1 * s2 <= 0 && s3 * s4 <= 0 && !(s1 === 0 && s2 === 0);
};
/** The wires a stroke crosses, each drawn as `points` along it. */
export function crossed<T>(wires: { wire: T; points: XY[] }[], stroke: XY[]): T[] {
  return wires
    .filter(({ points }) => points.some((p, i) => i > 0 && stroke.some((q, j) => j > 0 && cross(points[i - 1]!, p, stroke[j - 1]!, q))))
    .map((w) => w.wire);
}

type Rect = { x: number; y: number; w: number; h: number };
/** A note's line to a box it is about, as a wire is drawn: from the side of the note that faces the box to the box's
 * side that faces the note (left/right when they are further apart across than down, else top/bottom), each end
 * as near the other's middle as that side allows, the curve leaving each side square to it. */
export function sideLink(a: Rect, b: Rect): [XY, XY, XY, XY] {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const gapX = Math.abs(bc.x - ac.x) - (a.w + b.w) / 2;
  const gapY = Math.abs(bc.y - ac.y) - (a.h + b.h) / 2;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const across = gapX >= gapY;
  const sign = across ? Math.sign(bc.x - ac.x) || 1 : Math.sign(bc.y - ac.y) || 1;
  const end = (r: Rect, s: number, toward: XY): XY =>
    across
      ? { x: s > 0 ? r.x + r.w : r.x, y: clamp(toward.y, r.y + 12, r.y + r.h - 12) }
      : { x: clamp(toward.x, r.x + 12, r.x + r.w - 12), y: s > 0 ? r.y + r.h : r.y };
  const p0 = end(a, sign, bc);
  const p3 = end(b, -sign, ac);
  const reach = Math.max(24, (across ? Math.abs(p3.x - p0.x) : Math.abs(p3.y - p0.y)) / 2);
  const off = (p: XY, s: number): XY => (across ? { x: p.x + s * reach, y: p.y } : { x: p.x, y: p.y + s * reach });
  return [p0, off(p0, sign), off(p3, -sign), p3];
}
