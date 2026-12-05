// A composition's frame keys (ops/frame-keys.ts for the render cache, core/bake-key.ts for baked preview frames): a
// frame's key names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
// Pure: the caller brings the hash, the key of everything every frame shares (head) and what a group's files stamp.
import * as MG from './core.ts';
import type { Compiled, CompiledGroup } from './types.ts';

// what a group paints, whatever time it is placed at: its elements with their windows counted from its start
export const sceneKey = (s: CompiledGroup) => {
  const { start: _a, end: _b, startFrame: _c, endFrame: _d, index: _e, children: _f, layers, ...paint } = s;
  return {
    ...paint,
    layers: layers.map(({ start: _s, end: _n, startFrame, endFrame, ...l }) => ({ ...l, from: startFrame - s.startFrame, to: endFrame - s.startFrame })),
  };
};

export type Keying = {
  hash: (v: unknown) => string;
  /** The film's own head: everything its every frame shares. */
  head: string;
  /** A nested composition's head. */
  nestedHead: (k: Compiled) => string;
  /** Anything beyond the group's document that decides what it paints (the files it names, its components' code). */
  extra?: (s: CompiledGroup) => unknown[];
  theme?: string;
};

export function frameKeyer(c: Compiled, o: Keying): (n: number) => string {
  const keyers = new Map<Compiled, (n: number) => string>();
  const open = new Set<Compiled>();
  const theme = o.theme || c.meta.theme;
  const keyer = (k: Compiled): ((n: number) => string) => {
    const known = keyers.get(k);
    if (known) return known;
    const kfps = k.meta.fps;
    const hashes = new Map(k.groups.map((s) => [s.id, o.hash([sceneKey(s), ...(o.extra?.(s) ?? [])])]));
    const head = k === c ? o.head : o.nestedHead(k);
    const memo = new Map<number, string>();
    const fades = new Map<CompiledGroup['layers'][number], CompiledGroup['layers'][number]>();
    // a nested composition counts on a frame where it can be seen: its opacity, keyframes included, above 0 there or a
    // frame either side (a camera's motion blur averages the element over its shutter, up to a frame either way)
    const nestedOn = (g: CompiledGroup, t: number) =>
      g.layers.flatMap((l) => {
        const child = typeof l.props.composition === 'string' ? c.nested?.[l.props.composition] : undefined;
        if (!child || !MG.layerLive(l, g, t)) return [];
        // the element with its opacity alone, so only that prop is worked out at each time
        let fade = fades.get(l);
        if (!fade) fades.set(l, (fade = { ...l, props: { opacity: l.props.opacity }, anim: l.anim.filter((s) => s.prop === 'opacity'), path: undefined }));
        const seen = [t, t - 1 / kfps, t + 1 / kfps].some((x) => Number(MG.layerProps(fade, x - l.start, k, theme).opacity ?? 1) > 0);
        if (!seen) return [];
        const ct = MG.nestedTime(l.props, t - l.start, child);
        const at = ct === null ? null : Math.round(ct * child.meta.fps);
        return [[l.id, at === null ? null : open.has(child) ? l.props.composition : keyer(child)(at)]];
      });
    const key = (n: number) => {
      let v = memo.get(n);
      if (v === undefined) {
        open.add(k);
        const t = n / kfps;
        v = o.hash([
          head,
          MG.groupsAt(k, t).map((x) => [
            hashes.get(x.group.id),
            nestedOn(x.group, t),
            x.group.index,
            Math.round(x.lt * kfps),
            x.pin,
            x.inType,
            x.pout,
            x.outType,
          ]),
        ]);
        open.delete(k);
        memo.set(n, v);
      }
      return v;
    };
    keyers.set(k, key);
    return key;
  };
  return keyer(c);
}
