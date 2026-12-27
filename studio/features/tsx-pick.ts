// What can be picked in a composition written in TSX (docs/decisions/nodes.md §7, the shared pick): nothing, one layer,
// several layers (picked in the composition's graph, which stays open on them), one node of a layer, or one wire, and how a pick reads against the file as it is now: a layer or node that is no longer
// there (deleted here, by an agent or on another device) reads as the nearest thing that still is. Pure; the pick itself
// is tsx-picked.ts.
import { refsOf, wired } from '../../core/node-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { holdsNodes, isPicture, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { compLayers, namedIn } from './graph-model.ts';

export type TsxPick =
  | { kind: 'none' }
  | { kind: 'layer'; layer: string }
  | { kind: 'layers'; layers: string[] }
  | { kind: 'node'; layer: string; node: string }
  | { kind: 'wire'; layer: string; from: string; to: string; port: string };

export const NONE: TsxPick = { kind: 'none' };
/** A layer anywhere in the composition: the root's elements, a `<Group>` opened, and a `<Layer>` nested anywhere. */
export function findLayer(tree: TsxTree | null | undefined, id: string): TsxEl | null {
  const look = (els: TsxEl[]): TsxEl | null => {
    for (const e of els) {
      if (e.id === id) return e;
      const inner = look(e.children);
      if (inner) return inner;
    }
    return null;
  };
  const root = tree?.root[0];
  return root ? look(root.children) : null;
}

/** A card dropped on a drawing goes to the innermost layer that takes it. After a text's
 * first effect its glyphs come from a Text node, so skip that node and keep looking. */
export function effectLayerAt(tree: TsxTree | undefined, ids: string[], takes: (el: TsxEl) => boolean): string | null {
  const layers = tree ? compLayers(tree) : [];
  for (const id of ids) {
    const layer = layers.find((el) => el.id === id);
    if (layer && takes(layer)) return id;
  }
  // The usual notice names the unsupported target.
  return ids[0] ?? null;
}

/** The composition's layers these names stand for: a clip is named by its track too (`v1/card`), and what is inside a
 * layer stands for it. */
export function layersNamed(tree: TsxTree | null | undefined, names: string[]): string[] {
  if (!tree) return [];
  const layers = new Set(compLayers(tree).map((l) => l.id));
  return [
    ...new Set(
      names.flatMap((name) => {
        const at = findElement(tree, name);
        return 'why' in at
          ? []
          : at.path
              .slice(1)
              .filter((id) => layers.has(id))
              .slice(0, 1);
      }),
    ),
  ];
}

/** The rows of the element list these picks are: their layers, or the group itself where a group was picked. */
export const rowsNamed = (tree: TsxTree | null | undefined, names: string[]): string[] => [
  ...new Set(
    names.flatMap((name) => {
      const at = tree && findElement(tree, name);
      return at && !('why' in at) && at.el.tag === 'Group' ? [at.el.id] : layersNamed(tree, [name]);
    }),
  ),
];

/** A layer of the composition with nodes of its own, by id, or null: a `<Layer>`, or a video or an image with effects. */
export function layerAt(tree: TsxTree | null | undefined, id: string): TsxEl | null {
  const l = findLayer(tree, id);
  return l && holdsNodes(l) ? l : null;
}

/** The pick, read against the file now open: what is gone falls back to what holds it. */
export function shownPick(pick: TsxPick, tree: TsxTree | null | undefined): TsxPick {
  if (pick.kind === 'none') return pick;
  if (pick.kind === 'layers') return layersPick(pick.layers.filter((id) => findLayer(tree, id)));
  const layer = findLayer(tree, pick.layer);
  if (!layer) return NONE;
  if (pick.kind === 'layer') return pick;
  const has = (id: string) => layer.children.some((c) => c.id === id);
  if (pick.kind === 'node') return has(pick.node) ? pick : { kind: 'layer', layer: pick.layer };
  // a wire is there while its input still names its output
  const src = wired(layer).children.find((c) => c.id === pick.to)?.attrs[pick.port];
  const named = src === undefined ? [] : [...(refsOf(src) ?? []), ...namedIn(src)];
  // a picture's first effect takes the layer itself
  const from = has(pick.from) || (isPicture(layer) && pick.from === layer.id);
  return from && named.includes(pick.from) ? pick : { kind: 'layer', layer: pick.layer };
}

/** The layer the pick is in, or null (nothing, or several layers). */
export const pickedLayer = (p: TsxPick) => (p.kind === 'none' || p.kind === 'layers' ? null : p.layer);
/** The layers picked together in the composition's graph, or none. */
export const pickedLayers = (p: TsxPick): string[] => (p.kind === 'layers' ? p.layers : []);
/** Layers picked in the composition's graph: nothing when none is left. One stays a pick of layers (the composition's
 * graph stays open on it); a press without a key opens a layer's own graph. */
export const layersPick = (ids: string[]): TsxPick => (ids.length ? { kind: 'layers', layers: ids } : NONE);
/** The node the pick names, or null. */
export const pickedNode = (p: TsxPick) => (p.kind === 'node' ? p.node : null);
