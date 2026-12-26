// Indexes for finding a compiled element for editing without mixing audio or cameras into the painted list.
import type { Compiled, CompiledGroup, CompiledLayer } from './types.ts';

/** Every element of a compiled composition that is not a group, in every group, in order. */
export const layersOf = (c: Compiled): CompiledLayer[] => c.groups.flatMap((g) => g.layers);

/** A compiled element (not a group) by id. */
export const layerOf = (c: Compiled, id: string): CompiledLayer | undefined => {
  for (const g of c.groups) {
    const l = g.layers.find((x) => x.id === id);
    if (l) return l;
  }
  return undefined;
};

/** A group of a compiled composition by id ("" is the composition itself). */
export const groupOf = (c: Compiled, id: string): CompiledGroup | undefined => c.groups.find((g) => g.id === id);

/** The groups that share a group's parent, in order (the composition itself has none). */
export const siblingGroups = (c: Compiled, g: CompiledGroup): CompiledGroup[] => {
  if (g.parent === null) return [];
  const p = groupOf(c, g.parent)!;
  return p.children.filter((x) => x.group !== undefined).map((x) => groupOf(c, x.group!)!);
};
/** The group a group's transition replaces (the sibling before it), and the one that replaces it. */
export const prevGroup = (c: Compiled, g: CompiledGroup): CompiledGroup | undefined => {
  const s = siblingGroups(c, g);
  return s[s.indexOf(g) - 1];
};
export const nextGroup = (c: Compiled, g: CompiledGroup): CompiledGroup | undefined => {
  const s = siblingGroups(c, g);
  const i = s.indexOf(g);
  return i < 0 ? undefined : s[i + 1];
};

/** What an element plays as, on its own clock: a group, a painted layer, or a sound under the composition. */
export const timedOf = (c: Compiled, id: string): CompiledGroup | CompiledLayer | undefined =>
  groupOf(c, id) ?? layerOf(c, id) ?? c.audioLayers?.find((l) => l.id === id);

/**
 * An element with its own times (anim, typing, path) counted from its group's start instead of its own, for checks
 * that compare elements of one group on one clock.
 */
export function inGroupTime(l: CompiledLayer, g: CompiledGroup): CompiledLayer {
  const off = l.start - g.start;
  if (Math.abs(off) < 1e-9) return l;
  return {
    ...l,
    anim: l.anim.map((a) => ({ ...a, at: a.at + off })),
    ...(l.typing ? { typing: { ...l.typing, at: l.typing.at + off } } : {}),
    ...(l.path ? { path: l.path.map((p) => ({ ...p, at: p.at + off })) } : {}),
  };
}

/** Whether an element shows at absolute time t: inside its window, or past it when it ends with its group (which plays
 * on under a transition out), and is not left out by the timeline's switches (compile marks it off,
 * core/layer-switches.ts). */
export const layerLive = (l: CompiledLayer, g: CompiledGroup, t: number): boolean => !l.off && t >= l.start && (t < l.end || l.endFrame >= g.endFrame);
