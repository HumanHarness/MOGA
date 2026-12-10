// A composition's frame keys (ops/frame-keys.ts for the render cache, core/bake-key.ts for baked preview frames): a
// frame's key names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
// Pure: the caller brings the hash, the key of everything every frame shares (head) and what a group's files stamp.
import * as MG from './core.ts';
import { focusRefs } from './depth.ts';
import { placementKey } from './placement.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from './types.ts';

const isAnchor = (prop: string) => prop === 'anchorX' || prop === 'anchorY';
const hasAnchor = (l: CompiledLayer) => l.props.anchorX !== undefined || l.props.anchorY !== undefined || l.anim.some((s) => isAnchor(s.prop));

// what a group paints, whatever time it is placed at: its elements with their windows counted from its start
export const sceneKey = (s: CompiledGroup) => {
  const { start: _a, end: _b, startFrame: _c, endFrame: _d, index: _e, children: _f, transform: _transform, layers, ...paint } = s;
  return {
    ...paint,
    layers: layers.map((layer) => {
      const { start: _s, end: _n, startFrame, endFrame, ...l } = layer;
      if (hasAnchor(layer)) {
        const { anchorX: _x, anchorY: _y, ...props } = l.props;
        l.props = props;
        l.anim = l.anim.filter((s) => !isAnchor(s.prop));
      }
      return { ...l, from: startFrame - s.startFrame, to: endFrame - s.startFrame };
    }),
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
  /** A code element baked with a reduced backing buffer includes its scale for the frames it draws. */
  codeScale?: number;
  theme?: string;
};

/** A group's visible elements change at their start and end frames. Hash their documents and file stamps once per
 * such window, even when the playhead visits its frames out of order. */
function groupKeys(k: Compiled, g: CompiledGroup, o: Keying) {
  const edges = [...new Set(g.layers.flatMap((l) => (l.endFrame < g.endFrame ? [l.startFrame, l.endFrame] : [l.startFrame])))].sort((a, b) => a - b);
  const windows = new Map<number, { hash: string; anchored: CompiledLayer[] }>();
  const byId = new Map(g.layers.map((l) => [l.id, l]));
  // A fixed element's stacking, an adjustment's world and a run of components depend on DOM positions even when a
  // neighbour is hidden. Inline groups also sit among the elements in this order.
  const placed = g.layers.length > 0 && g.children.some((ch) => ch.group !== undefined);
  const structural = placed || g.layers.some((l) => l.fixed || l.type === 'adjustment' || l.type === 'component');
  const order = structural
    ? g.children.map((ch) => {
        const l = ch.layer === undefined ? undefined : byId.get(ch.layer);
        return l ? [l.id, l.type, !!l.fixed] : [ch.group];
      })
    : undefined;
  // A camera can track the depth of an element that is off screen, including one in another group.
  const targets = g.camera ? [...new Set(focusRefs(g.camera).map((r) => r.id))] : [];
  const focus = targets.length
    ? o.hash(
        targets.map((id) => {
          const l = MG.layersOf(k).find((l) => l.id === id || l.name === id);
          return l && [l.startFrame - g.startFrame, l.endFrame - g.startFrame, l.props.z, l.anim.filter((seg) => seg.prop === 'z')];
        }),
      )
    : undefined;
  return (frame: number) => {
    let lo = 0,
      hi = edges.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (edges[mid]! <= frame) lo = mid + 1;
      else hi = mid;
    }
    let key = windows.get(lo);
    if (key === undefined) {
      const live = g.layers.filter((l) => MG.layerLive(l, g, frame / k.meta.fps));
      const cards = new Set(live.flatMap((l) => (l.card ? [l.card] : [])));
      const selected = cards.size ? g.layers.filter((l) => cards.has(l.id) || MG.layerLive(l, g, frame / k.meta.fps)) : live;
      const partial = selected.length < g.layers.length;
      const group = partial ? { ...g, layers: selected } : g;
      const parts = [sceneKey(group), ...(o.extra?.(group) ?? [])];
      if (placed || (partial && structural)) parts.push(order);
      if (focus) parts.push(focus);
      key = { hash: o.hash(parts), anchored: selected.filter(hasAnchor) };
      windows.set(lo, key);
    }
    return key;
  };
}

export function frameKeyer(c: Compiled, o: Keying): (n: number) => string {
  const keyers = new Map<Compiled, (n: number) => string>();
  const open = new Set<Compiled>();
  const theme = o.theme || c.meta.theme;
  const keyer = (k: Compiled): ((n: number) => string) => {
    const known = keyers.get(k);
    if (known) return known;
    const kfps = k.meta.fps;
    const hashes = new Map(k.groups.map((s) => [s.id, groupKeys(k, s, o)]));
    const head = k === c ? o.head : o.nestedHead(k);
    const memo = new Map<number, string>();
    const cards = new Set(k.groups.flatMap((s) => s.layers.flatMap((l) => (l.card ? [l.card] : []))));
    const anchorsOn = (anchored: CompiledLayer[], t: number) =>
      anchored.map((l) => {
        // A card can still position attached elements outside its own window. They move relative to its resting pose.
        const card = cards.has(l.id);
        const p = MG.layerProps(l, t - l.start, k, theme);
        return [l.id, p.anchorX, p.anchorY, ...(card ? [l.props.anchorX, l.props.anchorY] : [])];
      });
    // An inline composition's placement is sampled on its own clock. Its first keyframe can leave an initial
    // stretch at the identity: those frames still match a bake made before the transform existed.
    const placement = (g: CompiledGroup, lt: number) =>
      g.transform ? placementKey(MG.layerProps(g.transform, lt, k, theme), k.meta.width, k.meta.height) : [];
    const fades = new Map<CompiledGroup['layers'][number], CompiledGroup['layers'][number]>();
    // a nested composition counts on a frame where it can be seen: its opacity, keyframes included, above 0 there or a
    // frame either side (a camera's motion blur averages the element over its shutter, up to a frame either way)
    const layerKeys = (g: CompiledGroup, t: number) =>
      g.layers.flatMap((l) => {
        if (o.codeScale && l.type === 'code' && MG.layerLive(l, g, t)) return [[l.id, 'codeScale', o.codeScale]];
        const child = typeof l.props.composition === 'string' ? c.nested?.[l.props.composition] : undefined;
        if (!child || !MG.layerLive(l, g, t)) return [];
        // the element with its opacity alone, so only that prop is worked out at each time
        let fade = fades.get(l);
        if (!fade) fades.set(l, (fade = { ...l, props: { opacity: l.props.opacity }, anim: l.anim.filter((s) => s.prop === 'opacity'), path: undefined }));
        const seen = [t, t - 1 / kfps, t + 1 / kfps].some((x) => Number(MG.layerProps(fade, x - l.start, k, theme).opacity ?? 1) > 0);
        if (!seen) return [];
        const lt = t - l.start;
        const ct = MG.nestedTime(MG.layerProps(l, lt, k, theme), lt, child);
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
          MG.groupsAt(k, t).map((x) => {
            const { hash, anchored } = hashes.get(x.group.id)!(n);
            return [
              hash,
              layerKeys(x.group, t),
              x.group.index,
              Math.round(x.lt * kfps),
              x.pin,
              x.inType,
              x.pout,
              x.outType,
              ...placement(x.group, x.lt),
              ...anchorsOn(anchored, t),
            ];
          }),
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
