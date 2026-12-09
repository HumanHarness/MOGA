// Indexes for finding a compiled element for editing without mixing audio or cameras into the painted list.
import type { Compiled, CompiledLayer } from './types.ts';

/** A compiled element (not a group) by id. */
export const layerOf = (c: Compiled, id: string): CompiledLayer | undefined => {
  for (const g of c.groups) {
    const l = g.layers.find((x) => x.id === id);
    if (l) return l;
  }
  return undefined;
};

/** A parameter target can also be an audio element or a composition's camera. */
export function paramLayerOf(c: Compiled, id: string) {
  const cam = /^(.*)@camera$/.exec(id);
  return cam ? c.groups.find((g) => g.id === cam[1])?.camera : (layerOf(c, id) ?? c.audioLayers?.find((l) => l.id === id));
}
