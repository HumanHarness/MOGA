// A file in the explicit form of docs/decisions/nodes.md (TB2b): every <Group> that only holds shapes becomes a <Layer>
// with its <Draw> and <Output> written out, and every path operation, copy (<Repeat>) or layout (<Row>, <Column>) that
// nests its inputs names them in `in`, each written above it. Nothing is left for the engine to work out: what is
// drawn, in what order, and what each node takes are all in the file. The frames are the same;
// test/depth-render.test.ts checks those that depend on depth.
//
// A <Group> stays a group when it is more than a picture of shapes: when it has its own time (`start`, `duration`,
// `speed`, `offset`, `time`, `fps`), a mask, a clip box, or a turn in depth; when it holds anything that is not a node
// (an image, a video, a component, another group, a list); when its shapes stand in the depth space around it, each at
// its own depth (a layer is one picture, at one depth); when what it holds plays at different times (a layer's nodes
// have its time, and one the shapes all write goes on the layer); or when it is inside a layer or a path operation
// already.
// Pure: answers a new tree and never changes the one it was given.

import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { freeId } from '../core/tsx-tree.ts';
import { earlier } from '../core/tsx-retime.ts';
import { valueOf } from '../core/tsx-values.ts';
import { isPath, refList, refOne, takesAny, takesIn } from '../core/node-edits.ts';

/** What a group keeps that a layer has no place for. */
const GROUP_ONLY = new Set(['start', 'duration', 'speed', 'offset', 'time', 'fps', 'mask', 'clip', 'w', 'h', 'rotateX', 'rotateY', 'perspective', 'originZ']);
/** The nodes a converted layer holds: the shapes of stage 1 (nodes.md, node catalogue) the engine draws today. */
const SHAPES = new Set(['Rect', 'Ellipse', 'Polygon', 'Star', 'Path', 'Text']);

/** How many inputs a path operation takes inside a layer (nodes.md, node catalogue); a nested one with more stays. */
const ARITY: Record<string, [number, number]> = { Subtract: [2, Infinity], Morph: [2, 2] };

/** Whether an element can be a node of a layer, its nested inputs included (each a Path, as a path operation takes;
 * anything a node, as a copy or a layout takes). */
function isNode(e: TsxEl): boolean {
  // what has a time of its own is a layer, never a layer's node
  if (e.attrs.start !== undefined || e.attrs.duration !== undefined) return false;
  if (takesIn(e.tag)) {
    if (e.attrs.in !== undefined) return !e.children.length;
    const [least, most] = ARITY[e.tag] ?? [1, Infinity];
    const n = e.children.length;
    return n >= least && n <= most && e.children.every((c) => (takesAny(e.tag) || isPath(c.tag)) && isNode(c));
  }
  if (e.tag === 'Text') return true;
  return SHAPES.has(e.tag) && !e.children.length;
}

/** The time every one of a group's children writes alike (each the same `start` and `duration`, or none), which its
 * layer takes from them, or null when they play at different times. */
function sharedTime(children: TsxEl[]): Record<string, string> | null {
  const { start, duration } = children[0]!.attrs;
  if (!children.every((c) => c.attrs.start === start && c.attrs.duration === duration)) return null;
  return { ...(start !== undefined ? { start } : {}), ...(duration !== undefined ? { duration } : {}) };
}

/** What the group says of itself, for a layer that starts when its shapes do: on the layer's own clock, not the
 * group's. Null when it cannot be read on another. */
function onOwnClock(g: TsxEl): Record<string, string> | null {
  const start = g.children[0]?.attrs.start;
  const v = start === undefined ? { kind: 'number' as const, n: 0 } : valueOf(start);
  const out: Record<string, string> = {};
  for (const [k, src] of Object.entries(g.attrs)) {
    const r = v.kind === 'number' ? earlier(src, v.n) : null;
    if (!r || 'why' in r) return null;
    out[k] = r.src;
  }
  return out;
}

/** The element without its time, as a node of a layer that has it. */
function untimed(e: TsxEl): TsxEl {
  const { start: _start, duration: _duration, ...attrs } = e.attrs;
  return { ...e, attrs };
}

/** Whether this group becomes a layer. */
export function becomesLayer(e: TsxEl): boolean {
  return (
    e.tag === 'Group' &&
    e.children.length > 0 &&
    !Object.keys(e.attrs).some((k) => GROUP_ONLY.has(k)) &&
    sharedTime(e.children) !== null &&
    onOwnClock(e) !== null &&
    e.children.every((c) => isNode(untimed(c)))
  );
}

/** A group's children as a layer's nodes: each nested input written above the node that takes it, under an id free in
 * the layer, and named in its `in`. Answers the nodes in order and the ids of the ones the group drew. */
function flatten(children: TsxEl[], taken: Set<string>): { nodes: TsxEl[]; top: string[] } {
  const nodes: TsxEl[] = [];
  const top: string[] = [];
  const place = (e: TsxEl, own = false): string => {
    let { attrs, children } = e;
    if (takesIn(e.tag) && attrs.in === undefined) {
      const ins = e.children.map((c) => place(c));
      attrs = { ...attrs, in: refList(ins) };
      children = [];
    }
    // the group's own children keep their ids; a nested input that has one of them is given another
    const id = own ? e.id : freeId(e.id, taken);
    taken.add(id);
    nodes.push({ ...e, id, attrs, children });
    return id;
  };
  for (const c of children) taken.add(c.id);
  for (const c of children) top.push(place(c, true));
  return { nodes, top };
}

/** The group as a layer: its nodes, its Draw listing what the group drew in the same order, its Output showing it,
 * and the time its shapes shared. */
export function toLayer(g: TsxEl): TsxEl {
  const taken = new Set<string>();
  const { nodes, top } = flatten(g.children.map(untimed), taken);
  const draw = freeId(`${g.id}-draw`, taken);
  taken.add(draw);
  const out = freeId(`${g.id}-out`, taken);
  return {
    ...g,
    tag: 'Layer',
    attrs: { ...(onOwnClock(g) ?? g.attrs), ...sharedTime(g.children) },
    children: [
      ...nodes,
      { id: draw, tag: 'Draw', attrs: { in: refList(top) }, children: [] },
      { id: out, tag: 'Output', attrs: { in: refOne(draw) }, children: [] },
    ],
  };
}

function walk(e: TsxEl, spatial: ReadonlySet<string>): TsxEl {
  if (!spatial.has(e.id) && becomesLayer(e)) return toLayer(e);
  // a layer or a path operation is left as it is: nothing in it becomes a layer (a copy or a layout outside a layer
  // may still hold groups that do)
  if (e.tag === 'Layer' || (takesIn(e.tag) && !takesAny(e.tag))) return e;
  return e.children.length ? { ...e, children: e.children.map((c) => walk(c, spatial)) } : e;
}

/** The file with every group of shapes a layer, written explicitly, but for the groups named in `spatial`, whose shapes
 * stand in the depth space around them. */
export function explicitLayers(t: TsxTree, spatial: ReadonlySet<string> = new Set()): TsxTree {
  return { ...t, root: t.root.map((e) => walk(e, spatial)) };
}
