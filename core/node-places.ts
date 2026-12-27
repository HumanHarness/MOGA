// Where the graph view draws each node, and the frames a person draws around boxes (docs/decisions/graph-view.md;
// nodes.md, place_nodes): `compositions/<name>.graph.json` beside the composition, synced as JSON is (ops/sync-kinds.ts:
// merged per property, so two people moving two boxes both keep their move). Nothing here is read when a frame is
// drawn: moving a box changes no frame key. A place is kept only for a node that exists (N7): a write that deletes or
// renames nodes is followed by `keepPlaces`, which drops or moves their places in the same step. Pure: every write
// answers a new file.

import { graphOf, isNote, wired, type Graph } from './node-edits.ts';
import { isPicture, type TsxEl } from './tsx-tree.ts';

/** A frame a person drew: where, how big, and its title. Kept by id, so frames merge one by one. */
export type Frame = { id: string; x: number; y: number; w: number; h: number; title: string };
/** One layer's graph view: each node's place (its box's top left), and the frames. Draw and Output have places too. */
export type LayerPlaces = { nodes: Record<string, { x: number; y: number }>; frames: Frame[] };
/** The whole file: per layer, by the layer's id, and the composition's own graph (what is written straight in the
 * `<Composition>`: its layers as boxes, its notes, sections and markers), under `composition`, apart from the layers so
 * that no layer id can stand for it. A file with no `composition` has no places there yet. */
export type GraphFile = { layers: Record<string, LayerPlaces>; composition?: LayerPlaces };
/** Whose places: a layer's, by its id, or the composition's own (null). */
export type PlacesOf = string | null;

export const emptyFile = (): GraphFile => ({ layers: {} });
const EMPTY: LayerPlaces = { nodes: {}, frames: [] };
export const placesOf = (f: GraphFile, who: PlacesOf): LayerPlaces => (who === null ? f.composition : f.layers[who]) ?? EMPTY;
const withPlaces = (f: GraphFile, who: PlacesOf, p: LayerPlaces): GraphFile =>
  who === null ? { ...f, composition: p } : { ...f, layers: { ...f.layers, [who]: p } };
/** Whose places an element's children have: the composition's own, or its layer's. */
const whoOf = (el: TsxEl): PlacesOf => (el.tag === 'Composition' ? null : el.id);

/** What a layer's graph has a box, a note or a frame for: its children, and a video or an image itself, where its chain of
 * effects starts, with the Output its order stands for. */
const boxIds = (layer: TsxEl) => new Set([...(isPicture(layer) ? [layer.id] : []), ...wired(layer).children.map((c) => c.id)]);

/** place_nodes: boxes put where they were let go. Only the layer's own nodes (its Draw and Output too), or the
 * composition's own children, have places: a box another copy deleted while it was held is not put back. */
export function placeNodes(f: GraphFile, layer: TsxEl, at: Record<string, { x: number; y: number }>): GraphFile {
  const who = whoOf(layer);
  const p = placesOf(f, who);
  const ids = boxIds(layer);
  const nodes = { ...p.nodes };
  for (const [id, xy] of Object.entries(at)) if (ids.has(id)) nodes[id] = { x: Math.round(xy.x), y: Math.round(xy.y) };
  return withPlaces(f, who, { ...p, nodes });
}

/** The boxes whose top left is inside a frame: what moves with it. */
export function inside(p: LayerPlaces, fr: Frame): string[] {
  return Object.entries(p.nodes)
    .filter(([, n]) => n.x >= fr.x && n.y >= fr.y && n.x < fr.x + fr.w && n.y < fr.y + fr.h)
    .map(([id]) => id);
}

/** A frame drawn, moved (with the boxes in it), resized, renamed or deleted. */
export type FrameEdit =
  | { add: Frame }
  | { move: string; dx: number; dy: number }
  /** sized from any corner: `x`, `y` move its top left too (the boxes in it stay where they are) */
  | { resize: string; w: number; h: number; x?: number; y?: number }
  | { rename: string; title: string }
  | { remove: string };
export function editFrame(f: GraphFile, layer: PlacesOf, e: FrameEdit): GraphFile {
  const p = placesOf(f, layer);
  if ('add' in e) {
    if (p.frames.some((x) => x.id === e.add.id)) return f;
    return withPlaces(f, layer, { ...p, frames: [...p.frames, { ...e.add, w: Math.max(80, e.add.w), h: Math.max(60, e.add.h) }] });
  }
  if ('remove' in e) return withPlaces(f, layer, { ...p, frames: p.frames.filter((x) => x.id !== e.remove) });
  const id = 'move' in e ? e.move : 'resize' in e ? e.resize : e.rename;
  const fr = p.frames.find((x) => x.id === id);
  if (!fr) return f;
  if ('move' in e) {
    const nodes = { ...p.nodes };
    for (const n of inside(p, fr)) nodes[n] = { x: nodes[n]!.x + Math.round(e.dx), y: nodes[n]!.y + Math.round(e.dy) };
    const moved = { ...fr, x: fr.x + Math.round(e.dx), y: fr.y + Math.round(e.dy) };
    return withPlaces(f, layer, { nodes, frames: p.frames.map((x) => (x.id === id ? moved : x)) });
  }
  const changed =
    'resize' in e
      ? { ...fr, x: Math.round(e.x ?? fr.x), y: Math.round(e.y ?? fr.y), w: Math.max(80, Math.round(e.w)), h: Math.max(60, Math.round(e.h)) }
      : { ...fr, title: e.title };
  return withPlaces(f, layer, { ...p, frames: p.frames.map((x) => (x.id === id ? changed : x)) });
}

/** The file after a write to the layer's nodes: places of nodes that are gone are dropped, a renamed node keeps its
 * place under its new id (`renamed`), and a node with no place gets one from `autoPlace` (by `heightOf` when given). Layers that are gone lose
 * their places. The composition's own places (`composition`: the `<Composition>` after the write, and its children
 * renamed) are kept the same way, but none is made up: the graph view lays out what has none. */
export function keepPlaces(
  f: GraphFile,
  layers: TsxEl[],
  renamed: Record<string, Record<string, string>> = {},
  heightOf?: (layer: string, id: string) => number,
  composition?: { el: TsxEl; renamed?: Record<string, string> },
): GraphFile {
  const out: GraphFile = { layers: {} };
  if (f.composition) {
    const re = composition?.renamed ?? {};
    const ids = new Set(composition?.el.children.map((c) => c.id));
    const nodes: LayerPlaces['nodes'] = {};
    for (const [id, xy] of Object.entries(f.composition.nodes)) {
      const now = re[id] ?? id;
      if (ids.has(now)) nodes[now] = xy;
    }
    out.composition = { nodes, frames: f.composition.frames };
  }
  for (const layer of layers) {
    const p = placesOf(f, layer.id);
    const re = renamed[layer.id] ?? {};
    const nodes: LayerPlaces['nodes'] = {};
    const ids = boxIds(layer);
    for (const [id, xy] of Object.entries(p.nodes)) {
      const now = re[id] ?? id;
      if (ids.has(now)) nodes[now] = xy;
    }
    // its chain is laid out by the graph view, where nobody placed it
    if (isPicture(layer)) out.layers[layer.id] = { nodes, frames: p.frames };
    else
      out.layers[layer.id] = {
        nodes: { ...autoPlace(graphOf(layer), layer, nodes, heightOf && ((id) => heightOf(layer.id, id))), ...nodes },
        frames: p.frames,
      };
  }
  return out;
}

const COL = 240;
const ROW = 120;
/** The space between two boxes of a column when their heights are known. */
const GAP = 24;
/** Places for the boxes that have none: a column per step from the nodes that take nothing (Draw and Output last),
 * below the boxes already in that column, each the height the graph view draws it (`heightOf`) and a gap below the
 * one above, or a fixed row of 120 when no heights are given. A box placed once keeps its place; this never moves
 * one. */
export function autoPlace(g: Graph, layer: TsxEl, have: LayerPlaces['nodes'], heightOf?: (id: string) => number): LayerPlaces['nodes'] {
  const step = (id: string) => (heightOf ? heightOf(id) + GAP : ROW);
  const depth = new Map<string, number>();
  const d = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    depth.set(id, 0);
    const v = Math.max(0, ...(g.takes.get(id) ?? []).map((s) => d(s) + 1));
    depth.set(id, v);
    return v;
  };
  for (const n of g.nodes) d(n.id);
  const last = Math.max(0, ...depth.values()) + 1;
  const col = (id: string) => (id === g.draw?.id ? last : id === g.output?.id ? last + 1 : (depth.get(id) ?? 0));
  const used = new Map<number, number>();
  for (const [id, xy] of Object.entries(have)) used.set(col(id), Math.max(used.get(col(id)) ?? 0, xy.y + step(id)));
  const out: LayerPlaces['nodes'] = {};
  for (const c of layer.children) {
    // a note, frame or marker is not a box: the graph view places it by what it is about (or its frame entry)
    if (have[c.id] || isNote(c)) continue;
    const k = col(c.id);
    const y = used.get(k) ?? 40;
    out[c.id] = { x: 40 + k * COL, y };
    used.set(k, y + step(c.id));
  }
  return out;
}

/** What breaks N7: a place or a frame entry for a layer or node that is not there (in the composition's own graph:
 * a place for a child it does not have). */
export function strayPlaces(f: GraphFile, layers: TsxEl[], composition?: TsxEl): string[] {
  const out: string[] = [];
  const top = new Set(composition?.children.map((c) => c.id));
  for (const id of Object.keys(f.composition?.nodes ?? {})) if (!top.has(id)) out.push(`composition/${id}`);
  for (const [l, p] of Object.entries(f.layers)) {
    const layer = layers.find((x) => x.id === l);
    if (!layer) {
      out.push(`layer ${l}`);
      continue;
    }
    const ids = new Set(layer.children.map((c) => c.id));
    for (const id of Object.keys(p.nodes)) if (!ids.has(id)) out.push(`${l}/${id}`);
    for (const c of layer.children) if (!p.nodes[c.id]) out.push(`${l}/${c.id} has no place`);
  }
  return out;
}
