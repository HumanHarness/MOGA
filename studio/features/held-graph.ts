// A box of the graph view held under the hand (graph-view.tsx): the `graph` adapter of held-value.ts. Drawn where the
// hand has it at once; written once, as it is let go, with place_nodes (tsx-open.ts placeTsx), which writes graph.json
// alone; and drawn there until the places that write answered have come back, so the box never jumps back in between.
import { untracked } from 'nsh';
import { scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { layerGraph, placesFor } from './graph-model';
import { editTsx, placeTsx, tsxState } from './tsx-open';
import type { NodeEdit } from '../../core/node-edits.ts';

type At = { x: number; y: number };

/** Where each box held or on its way is drawn, by layer/node. */
export const placeDrafts = scoped<Record<string, At>>({});

const keyOf = (layer: string, node: string) => `${layer}/${node}`;

/** One box of one layer. `shown` is where it is drawn without a draft (its place in graph.json, or the automatic
 * layout's): letting go there writes nothing. `rest` is where the boxes with no place yet are drawn: written with it,
 * so the first box placed does not lay the others out again around it. */
export function graphHeld(
  layer: string,
  node: string,
  shown: () => At,
  rest: () => Record<string, At> = () => ({}),
  splice?: (at: At) => { edit: NodeEdit; places: Record<string, At> } | undefined,
): Adapter {
  const key = keyOf(layer, node);
  const forget = () =>
    placeDrafts.update((x) => {
      const { [key]: _, ...rest } = x;
      return rest;
    });
  return {
    key: `graph:${key}`,
    frame: { not: 'a box of the graph view is placed in graph.json, which draws nothing' },
    doc: () => untracked(tsxState).places?.layers[layer]?.nodes[node] ?? shown(),
    draw: (v) => placeDrafts.update((d) => ({ ...d, [key]: v as At })),
    write: (v) => {
      const at = { ...rest(), [node]: v as At };
      const drop = splice?.(v as At);
      return drop ? editTsx({ layer, edit: drop.edit, at: { ...at, ...drop.places } }) : placeTsx(layer, { at });
    },
    // the places come back with the write's own answer: nothing else to wait for
    settle: (written) => written.then(() => undefined),
    drop: (v) => {
      const now = untracked(placeDrafts)[key];
      if (now && now.x === (v as At).x && now.y === (v as At).y) forget();
    },
    undraw: forget,
  };
}

/** Several boxes of one layer moved together: drawn where the hand has them at once, written in one place_nodes as
 * they are let go. The value is each box's place, by id. */
export function graphHeldMany(layer: string, nodes: string[], shown: () => Record<string, At>, rest: () => Record<string, At> = () => ({})): Adapter {
  const keys = nodes.map((n) => keyOf(layer, n));
  const forget = () =>
    placeDrafts.update((x) => {
      const out = { ...x };
      for (const k of keys) delete out[k];
      return out;
    });
  return {
    key: `graph:${layer}/${nodes.join('+')}`,
    frame: { not: 'a box of the graph view is placed in graph.json, which draws nothing' },
    doc: () => {
      const p = untracked(tsxState).places?.layers[layer]?.nodes ?? {};
      const s = shown();
      return Object.fromEntries(nodes.map((n) => [n, p[n] ?? s[n]!]));
    },
    draw: (v) => placeDrafts.update((d) => ({ ...d, ...Object.fromEntries(nodes.map((n) => [keyOf(layer, n), (v as Record<string, At>)[n]!])) })),
    write: (v) => placeTsx(layer, { at: { ...rest(), ...(v as Record<string, At>) } }),
    settle: (written) => written.then(() => undefined),
    drop: (v) => {
      const now = untracked(placeDrafts);
      const at = v as Record<string, At>;
      if (nodes.every((n) => now[keyOf(layer, n)]?.x === at[n]?.x && now[keyOf(layer, n)]?.y === at[n]?.y)) forget();
    },
    undraw: forget,
  };
}

/** Where a box is drawn while held or on its way, or undefined for its place. */
export const placeDraft = (layer: string, node: string) => placeDrafts()[keyOf(layer, node)];
/** A box moved under the hand: drawn there at once, nothing written. */
export const holdPlace = (a: Adapter, at: At | Record<string, At>) => held().hold(a, at);
/** Let go: written once, when it moved. */
export const commitPlace = (a: Adapter) => held().commit(a.key);
/** Let go without writing (Escape). */
export const cancelPlace = (a: Adapter) => held().cancel(a.key);

/** Where the boxes the file gives no place are drawn now (laid out by what each takes): written with the first place
 * or frame written, so the layout a person sees is the one kept. */
export function unplaced(layer: TsxEl): Record<string, At> {
  const p = placesFor(tsxState().places, layer.id);
  const g = layerGraph(layer, p);
  return Object.fromEntries([...g.boxes.filter((b) => !p?.nodes[b.id]), ...g.notes.filter((n) => !n.placed)].map((b) => [b.id, { x: b.x, y: b.y }]));
}
