// What can be picked in a composition written in TSX (docs/decisions/nodes.md §7, the shared pick): nothing, one layer,
// one node of a layer, or one wire, and how a pick reads against the file as it is now: a layer or node that is no longer
// there (deleted here, by an agent or on another device) reads as the nearest thing that still is. Pure; the pick itself
// is tsx-picked.ts.
import { refsOf } from '../../core/node-edits.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { namedIn } from './graph-model.ts';

export type TsxPick =
  | { kind: 'none' }
  | { kind: 'layer'; layer: string }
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

/** The pick, read against the file now open: what is gone falls back to what holds it. */
export function shownPick(pick: TsxPick, tree: TsxTree | null | undefined): TsxPick {
  if (pick.kind === 'none') return pick;
  const layer = findLayer(tree, pick.layer);
  if (!layer) return NONE;
  if (pick.kind === 'layer') return pick;
  const has = (id: string) => layer.children.some((c) => c.id === id);
  if (pick.kind === 'node') return has(pick.node) ? pick : { kind: 'layer', layer: pick.layer };
  // a wire is there while its input still names its output
  const src = layer.children.find((c) => c.id === pick.to)?.attrs[pick.port];
  const named = src === undefined ? [] : [...(refsOf(src) ?? []), ...namedIn(src)];
  return has(pick.from) && named.includes(pick.from) ? pick : { kind: 'layer', layer: pick.layer };
}

/** The layer the pick is in, or null. */
export const pickedLayer = (p: TsxPick) => (p.kind === 'none' ? null : p.layer);
/** The node the pick names, or null. */
export const pickedNode = (p: TsxPick) => (p.kind === 'node' ? p.node : null);
