// What the graph view draws (docs/decisions/graph-view.md, nodes.md TB10), worked out from the TSX tree and the places in
// graph.json, pure: a box per node with its typed ports, a wire per reference, and the composition's graph (a box per
// layer, the references that cross layers). Nothing here is drawn or written: graph-view.tsx draws it, and every write
// goes through core/node-edits.ts and place_nodes.
import { importedTags } from '../../core/tsx-tree.ts';
import type { GraphFile, LayerPlaces } from '../../core/node-places.ts';
import {
  aboutOf,
  graphOf,
  isEffect,
  isNote,
  isPath,
  isPoints,
  refsOf,
  statesOf,
  takesAny,
  takesIn,
  type Graph,
  type NodeState,
} from '../../core/node-edits.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';

/** What a wire carries, and the colour of the ports that take it (nodes.md §4). */
export type PortType = 'Path' | 'Vector' | 'Pixel' | 'Points';

/** One input of a box: a port, the type it takes, and the ids it names, in order. `through`: named inside an
 * expression (`ref`, `prop`, `size`), drawn as such. */
export type Port = { name: string; type: PortType | null; refs: string[]; through?: true };
/** A value written on the box, as source: a literal, keyframes, an expression. */
export type BoxValue = { name: string; src: string };
export type Box = {
  id: string;
  tag: string;
  /** Draw and Output: the layer's own boxes, written like any node */
  fixed: boolean;
  out: PortType | null;
  state: NodeState | null;
  ports: Port[];
  values: BoxValue[];
  x: number;
  y: number;
};
export type Wire = { from: string; to: string; port: string; through: boolean };
/** A `<Note>` in the layer: its text, the boxes it is about, and where it sits (graph.json's place, else above them). */
export type NoteBox = { id: string; text: string; about: string[]; x: number; y: number; placed: boolean };
/** A `<Section>` in the layer: its title and the boxes it holds (`of`), where it sits and how big (graph.json's frame by
 * its id, else fitted round what it holds). `placed`: graph.json has it. */
export type GraphFrame = { id: string; title: string; of: string[]; x: number; y: number; w: number; h: number; placed: boolean };
export type LayerGraph = { layer: string; boxes: Box[]; wires: Wire[]; frames: GraphFrame[]; notes: NoteBox[] };

/** A box's width, its header's height and a row's: the wires' ends and the canvas size are worked out from them. */
export const BOX_W = 208;
export const HEAD_H = 36;
export const ROW_H = 26;

/** The attributes that are wires (shown as ports), not values. */
const WIRE_ATTRS = new Set(['in', 'of', 'map']);

/** What a node gives out: the type a port of another node must take for a wire to go there. */
export function outType(e: TsxEl): PortType | null {
  if (e.tag === 'Output') return null;
  if (e.tag === 'Draw' || isEffect(e)) return 'Pixel';
  if (isPoints(e.tag)) return 'Points';
  // a path operation or a shape with no paint is an outline; with a fill or a stroke it is drawn
  if (isPath(e.tag) && e.attrs.fill === undefined && e.attrs.stroke === undefined) return 'Path';
  return 'Vector';
}

/** The type port `name` of a node takes. */
function portType(e: TsxEl, name: string): PortType | null {
  if (e.tag === 'Output') return 'Pixel';
  if (e.tag === 'Draw') return 'Vector';
  if (isEffect(e)) return 'Pixel';
  if (name === 'of') return 'Vector';
  if (!takesIn(e.tag)) return null;
  if (e.tag === 'Solver' || e.tag === 'Instances') return 'Points';
  return takesAny(e.tag) ? 'Vector' : 'Path';
}

/** The ids named inside an expression: `ref("a")`, `prop("a", …)`, `size("a")`. */
export function namedIn(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\b(?:ref|prop|size)\(\s*(?:"([^"]*)"|'([^']*)')/g)) out.push(m[1] ?? m[2]!);
  return [...new Set(out)];
}

/** A layer's graph: each of its children a box at its place (graph.json's, else the automatic layout's), each wire
 * one reference. A reference written inside an expression is a wire marked through it. */
export function layerGraph(layer: TsxEl, places: LayerPlaces | null): LayerGraph {
  const g = graphOf(layer);
  const states = statesOf(g);
  const ids = new Set(layer.children.map((c) => c.id));
  const have = places?.nodes ?? {};
  const boxes: Box[] = [];
  const wires: Wire[] = [];
  for (const c of layer.children) {
    if (isNote(c)) continue;
    const ports: Port[] = [];
    const values: BoxValue[] = [];
    for (const [name, src] of Object.entries(c.attrs)) {
      if (WIRE_ATTRS.has(name)) {
        const refs = (refsOf(src) ?? namedIn(src)).filter((r) => ids.has(r));
        ports.push({ name, type: portType(c, name), refs });
        for (const r of refs) wires.push({ from: r, to: c.id, port: name, through: false });
        continue;
      }
      const named = namedIn(src).filter((r) => ids.has(r) && r !== c.id);
      if (named.length) {
        ports.push({ name, type: null, refs: named, through: true });
        for (const r of named) wires.push({ from: r, to: c.id, port: name, through: true });
      }
      values.push({ name, src });
    }
    // Draw's list is its stacking: a port per node it draws, top last, as the file writes it
    const xy = have[c.id] ?? { x: NaN, y: NaN };
    boxes.push({
      id: c.id,
      tag: c.tag,
      fixed: c.tag === 'Draw' || c.tag === 'Output',
      out: outType(c),
      state: states.get(c.id) ?? null,
      ports,
      values,
      x: xy.x,
      y: xy.y,
    });
  }
  placeRest(g, boxes);
  return { layer: layer.id, boxes, wires, frames: framesOf(layer, boxes, places), notes: notesOf(layer, boxes, have) };
}

/** Room round what a frame holds, and the note's size. */
export const FRAME_PAD = 20;
export const NOTE_W = 220;
export const NOTE_H = 88;

/** The layer's frames: each `<Section>` where graph.json has it, or fitted round the boxes it holds. */
function framesOf(layer: TsxEl, boxes: Box[], places: LayerPlaces | null): GraphFrame[] {
  return layer.children
    .filter((c) => c.tag === 'Section')
    .map((c) => {
      const of = aboutOf(c);
      const title = unquote(c.attrs.title) ?? c.id;
      const kept = places?.frames.find((f) => f.id === c.id);
      if (kept) return { id: c.id, title, of, x: kept.x, y: kept.y, w: kept.w, h: kept.h, placed: true };
      const held = boxes.filter((b) => of.includes(b.id));
      if (!held.length) return { id: c.id, title, of, x: 40, y: 40, w: 320, h: 200, placed: false };
      const x = Math.min(...held.map((b) => b.x)) - FRAME_PAD;
      const y = Math.min(...held.map((b) => b.y)) - FRAME_PAD;
      const w = Math.max(...held.map((b) => b.x + BOX_W)) + FRAME_PAD - x;
      const h = Math.max(...held.map((b) => b.y + boxHeight(b))) + FRAME_PAD - y;
      return { id: c.id, title, of, x, y, w, h, placed: false };
    });
}

/** The layer's notes: each `<Note>` where graph.json has it, or above the boxes it is about (stacked when several are
 * about the same), or right of everything when it is about none. */
function notesOf(layer: TsxEl, boxes: Box[], have: Record<string, { x: number; y: number }>): NoteBox[] {
  const right = Math.max(40, ...boxes.map((b) => b.x + BOX_W + 48));
  let free = 24;
  const above = new Map<string, number>();
  return layer.children
    .filter((c) => c.tag === 'Note')
    .map((c) => {
      const about = aboutOf(c);
      const text = unquote(c.attrs.text) ?? '';
      const at = have[c.id];
      if (at) return { id: c.id, text, about, x: at.x, y: at.y, placed: true };
      const held = boxes.filter((b) => about.includes(b.id));
      if (!held.length) {
        free += NOTE_H + 16;
        return { id: c.id, text, about, x: right, y: free - NOTE_H - 16, placed: false };
      }
      const key = about.join(',');
      const n = above.get(key) ?? 0;
      above.set(key, n + 1);
      const x = (Math.min(...held.map((b) => b.x)) + Math.max(...held.map((b) => b.x + BOX_W))) / 2 - NOTE_W / 2;
      const top = Math.min(...held.map((b) => b.y));
      const y = top - (NOTE_H + 24) * (n + 1);
      // above them when there is room, else under the lowest box in the note's way
      if (y >= 0) return { id: c.id, text, about, x: Math.max(0, x), y, placed: false };
      const nx = Math.max(0, x);
      const below = Math.max(...boxes.filter((b) => b.x < nx + NOTE_W && b.x + BOX_W > nx).map((b) => b.y + boxHeight(b)), top);
      return { id: c.id, text, about, x: nx, y: clear(boxes, nx, below + 24 + (NOTE_H + 16) * n), placed: false };
    });
}

/** The first y from y down where a note at x lies on no box. */
function clear(boxes: Box[], x: number, y: number): number {
  for (let i = 0; i < boxes.length; i++) {
    const hit = boxes.find((b) => b.x < x + NOTE_W && b.x + BOX_W > x && b.y < y + NOTE_H && b.y + boxHeight(b) > y);
    if (!hit) return y;
    y = hit.y + boxHeight(hit) + 24;
  }
  return y;
}

/** An attribute's text: a string literal's, or a template literal's (`{`…`}`), or undefined. */
export function unquote(src: string | undefined): string | undefined {
  if (src === undefined) return undefined;
  const s = src.trim();
  const m = /^"([\s\S]*)"$/.exec(s) ?? /^\{\s*`([\s\S]*)`\s*\}$/.exec(s) ?? /^\{\s*"([\s\S]*)"\s*\}$/.exec(s);
  return m ? m[1] : s;
}

const COL = 248;
const GAP = 24;
/** Places for the boxes the file gives none, as the automatic layout of core/node-places.ts does (a column per step
 * from the nodes that take nothing; Draw, then each effect in its chain, then Output after them), stepping down a column
 * by each box's own height so none overlaps. A box placed keeps its place; this never moves one. */
function placeRest(g: Graph, boxes: Box[]) {
  const depth = new Map<string, number>();
  const d = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    depth.set(id, 0);
    const v = Math.max(0, ...(g.takes.get(id) ?? []).map((s) => d(s) + 1));
    depth.set(id, v);
    return v;
  };
  for (const n of g.nodes) d(n.id);
  const last = Math.max(-1, ...depth.values()) + 1;
  const col = (id: string) => {
    if (id === g.draw?.id) return last;
    const fx = g.effects.findIndex((e) => e.id === id);
    if (fx >= 0) return last + 1 + fx;
    if (id === g.output?.id) return last + 1 + g.effects.length;
    return depth.get(id) ?? 0;
  };
  const used = new Map<number, number>();
  for (const b of boxes) if (Number.isFinite(b.x)) used.set(col(b.id), Math.max(used.get(col(b.id)) ?? 0, b.y + boxHeight(b) + GAP));
  for (const b of boxes) {
    if (Number.isFinite(b.x)) continue;
    const k = col(b.id);
    const y = used.get(k) ?? 24;
    b.x = 40 + k * COL;
    b.y = y;
    used.set(k, y + boxHeight(b) + GAP);
  }
}

/** Where a wire ends on its box: the output at the header's right, an input at its port's row on the left. A port
 * that takes a list (Draw's `in`) is one row with a count; its wires end spread down the port in the list's order, so
 * the stacking reads from the wires. */
export function portAt(b: Box, port: string | null, ref?: string): { x: number; y: number } {
  if (port === null) return { x: b.x + BOX_W, y: b.y + HEAD_H / 2 };
  const row = b.ports.findIndex((p) => p.name === port);
  if (row < 0) return { x: b.x, y: b.y + HEAD_H / 2 };
  const p = b.ports[row]!;
  const i = ref === undefined ? -1 : p.refs.indexOf(ref);
  const spread = i < 0 || p.refs.length < 2 ? 0 : (i - (p.refs.length - 1) / 2) * listStep(p.refs.length);
  return { x: b.x, y: b.y + HEAD_H + row * ROW_H + ROW_H / 2 + spread };
}
/** How far apart a list port's wires end: a few points, closer as the list grows, all within the row. */
export const listStep = (n: number) => Math.min(6, (ROW_H - 8) / Math.max(1, n - 1));
/** A box's height: its header, its ports, its values. */
export const boxHeight = (b: Box) => HEAD_H + (b.ports.length + b.values.length) * ROW_H + 6;

/** The size the boxes and frames take, with room around them. */
export function extent(boxes: { x: number; y: number; h: number }[], frames: { x: number; y: number; w: number; h: number }[] = []) {
  let w = 0;
  let h = 0;
  for (const b of boxes) {
    w = Math.max(w, b.x + BOX_W);
    h = Math.max(h, b.y + b.h);
  }
  for (const f of frames) {
    w = Math.max(w, f.x + f.w);
    h = Math.max(h, f.y + f.h);
  }
  return { width: w + 80, height: h + 80 };
}

// ---------------------------------------------------------------- the composition's graph

/** A reference from one layer to another: what names it (`prop`, `parent`, `matte`, an adjustment's `to`, a sound's
 * `level`), from the layer or one of its nodes. */
export type CompWire = { from: string; to: string; attr: string; targets?: string[] };
export function wireLabel({ from, targets, to, attr }: CompWire) {
  return { from: targets?.length ? from + ' / ' + targets.join(', ') : from, to, attr };
}
export type CompBox = { id: string; tag: string; nodes: number; x: number; y: number };
export type CompGraph = { boxes: CompBox[]; wires: CompWire[] };

/** The layers of a composition: its root's elements, a `<Group>` (a timeline folder) opened, since the graph shows data,
 * not folders. */
export function compLayers(tree: TsxTree): TsxEl[] {
  const open = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Group' ? open(e.children) : isNote(e) ? [] : [e]));
  return open(tree.root[0]?.children ?? []);
}

/** Existing layout arguments can be rebound to a unique caller element. Skip local node ids,
 * the reader itself and layers already depending on it. */
export function layoutTargets(tree: TsxTree, reader: string, attr: string) {
  if (['parent', 'matte', 'to', 'in', 'of', 'map'].includes(attr)) return [];
  const layers = compLayers(tree);
  const tag = layers.find((l) => l.id === reader)?.tag;
  if (!tag || !importedTags(tree).has(tag)) return [];
  const { wires } = compGraph(tree);
  const blocked = new Set([reader]);
  for (const id of blocked) for (const w of wires) if (w.from === id) blocked.add(w.to);
  const ids = new Map<string, string | null>();
  const add = (el: TsxEl, owner: string) => {
    ids.set(el.id, ids.has(el.id) ? null : owner);
    if (el.tag !== 'Layer') for (const c of el.children) add(c, owner);
  };
  for (const layer of layers) add(layer, layer.id);
  return [...ids].flatMap(([value, owner]) =>
    owner && !blocked.has(owner) && /^[a-zA-Z_][\w-]*$/.test(value) ? [{ value, title: value === owner ? value : owner + ' / ' + value }] : [],
  );
}

export const COMP_ROW = 112;
export const COMP_COL = 240;

/** The composition's graph: a box per layer, in stacking order (top first, as a layer list reads, left to right), and
 * a wire per reference that crosses layers. A layer that others read stands a row above them. */
export function compGraph(tree: TsxTree): CompGraph {
  const layers = compLayers(tree);
  // A reference to a child of a layout leaves the box of its owning layer.
  // An ambiguous child id cannot identify a source box.
  const owners = new Map<string, string | null>();
  const index = (e: TsxEl, owner: string) => {
    owners.set(e.id, owners.has(e.id) ? null : owner);
    for (const c of e.children) index(c, owner);
  };
  for (const l of layers) index(l, l.id);
  const edges = new Map<string, CompWire>();
  for (const l of layers) {
    const scan = (e: TsxEl) => {
      for (const [attr, src] of Object.entries(e.attrs)) {
        const named = [...(attr === 'parent' || attr === 'matte' || attr === 'to' ? (refsOf(src) ?? []) : []), ...namedIn(src)];
        for (const r of named) {
          const from = owners.get(r);
          if (!from || from === l.id) continue;
          const key = `${from}>${l.id}:${attr}`;
          const edge: CompWire = edges.get(key) ?? { from, to: l.id, attr };
          if (from !== r && !edge.targets?.includes(r)) (edge.targets ??= []).push(r);
          edges.set(key, edge);
        }
      }
      for (const c of e.children) scan(c);
    };
    scan(l);
  }
  const wires = [...edges.values()];
  const depth = new Map<string, number>();
  const d = (id: string, trail = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (trail.has(id)) return 0;
    trail.add(id);
    const v = Math.max(0, ...wires.filter((w) => w.to === id).map((w) => d(w.from, trail) + 1));
    depth.set(id, v);
    return v;
  };
  const top = [...layers].reverse();
  // room above for a section's title, when the composition has a section
  const y0 = (tree.root[0]?.children ?? []).some((c) => c.tag === 'Section') ? 64 : 24;
  const boxes = top.map((l, i) => ({ id: l.id, tag: l.tag, nodes: l.children.length, x: 40 + i * COMP_COL, y: y0 + d(l.id) * COMP_ROW }));
  return { boxes, wires };
}

/** The places of a file for one layer (null: the composition's own graph), or none. */
export const placesFor = (f: GraphFile | null | undefined, layer: string | null): LayerPlaces | null =>
  (layer === null ? f?.composition : f?.layers[layer]) ?? null;

/** A composition graph's layer box, as compGraph draws it. */
export const COMP_W = 200;
export const COMP_H = 72;
/** What is written straight in the composition for people and agents, drawn in its graph (issue 1252): each `<Note>`
 * under the first layer it is about (or in a row under the layers), each `<Section>` round the layers it holds (`of`),
 * or, holding none yet, in a row of its own under the notes. Neither has a place of its own: the composition graph's
 * boxes are laid out each time, and what is drawn round them follows. */
export function compExtras(tree: TsxTree, boxes: CompBox[]): { notes: NoteBox[]; frames: GraphFrame[] } {
  const top = (tree.root[0]?.children ?? []).filter(isNote);
  const under = Math.max(24, ...boxes.map((b) => b.y + COMP_H)) + 48;
  const taken = new Map<number, number>();
  const notes = top
    .filter((c) => c.tag === 'Note')
    .map((c, i) => {
      const about = aboutOf(c);
      const first = boxes.find((b) => about.includes(b.id));
      const x = first ? first.x : 40 + i * (NOTE_W + 24);
      const n = taken.get(x) ?? 0;
      taken.set(x, n + 1);
      return { id: c.id, text: unquote(c.attrs.text) ?? '', about, x, y: under + n * (NOTE_H + 16), placed: false };
    });
  const below = Math.max(under, ...notes.map((n) => n.y + NOTE_H + 16)) + FRAME_PAD + 32;
  let free = 40;
  const frames = top
    .filter((c) => c.tag === 'Section')
    .map((c) => {
      const of = aboutOf(c);
      const title = unquote(c.attrs.title) ?? c.id;
      const held = boxes.filter((b) => of.includes(b.id));
      if (!held.length) {
        const x = free;
        free += COMP_W + FRAME_PAD * 2 + 24;
        return { id: c.id, title, of, x, y: below, w: COMP_W + FRAME_PAD * 2, h: COMP_H + FRAME_PAD * 2, placed: false };
      }
      const x = Math.min(...held.map((b) => b.x)) - FRAME_PAD;
      const y = Math.min(...held.map((b) => b.y)) - FRAME_PAD;
      return {
        id: c.id,
        title,
        of,
        x,
        y,
        w: Math.max(...held.map((b) => b.x + COMP_W)) + FRAME_PAD - x,
        h: Math.max(...held.map((b) => b.y + COMP_H)) + FRAME_PAD - y,
        placed: false,
      };
    });
  return { notes, frames };
}
