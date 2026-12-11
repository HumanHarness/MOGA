// A composition's frame keys (ops/frame-keys.ts for the render cache, core/bake-key.ts for baked preview frames): a
// frame's key names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
// Pure: the caller brings the hash, the key of everything every frame shares (head) and what a group's files stamp.
import * as MG from './core.ts';
import { focusRefs, hiddenByProps, onCard, spaceOf } from './depth.ts';
import { placementKey } from './placement.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from './types.ts';

// The stage reads these properties from layerProps for placement. Keep the static document and
// the evaluated values separate so a long track (or a Code page) is never serialized per frame.
const poseProps = new Set(['x', 'y', 'scale', 'anchorX', 'anchorY']);
const poseOf = (p: CompiledLayer['props']) => [p.x, p.y, p.scale, p.anchorX, p.anchorY];

function layerKey(l: CompiledLayer, g: CompiledGroup, k: Compiled, theme: string, sample: boolean) {
  const { start, end: _end, startFrame, endFrame, ...doc } = l;
  const from = startFrame - g.startFrame;
  if (!sample) return { doc: { ...doc, from, to: endFrame - g.startFrame } };

  const { x, y, scale, anchorX, anchorY, ...props } = l.props;
  const anim = l.anim.filter((s) => !poseProps.has(s.prop));
  const { path, anim: _anim, props: _props, ...rest } = doc;
  // Plain shapes and pictures only read their local time through their pose. A move or trim
  // is already identified by membership in the visible window and the pose at this time.
  // Other tracks and clocks (Code seeks, nestedTime, text carets, idle bob) still need their origin.
  const clock = anim.length || l.idle || l.type === 'code' || l.type === 'composition' || (l.type === 'text' && (l.typing || props.caret || props.split));
  // runtime.motionBlur measures the layer's displacement since the shutter opened, including
  // fractions of a frame. Include this sample even for reduced-motion previews (safe extra misses).
  const angle = l.motionBlur === true ? 180 : Number(l.motionBlur) || 0;
  // layerProps builds an evaluation plan for its input. Restrict that plan to the five
  // properties being sampled; other tracks already have their full source in the window key.
  const placement = { ...l, props: { x, y, scale, anchorX, anchorY }, anim: l.anim.filter((s) => poseProps.has(s.prop)) };
  const at = (t: number) => {
    const lt = t - start;
    const pose = poseOf(MG.layerProps(placement, lt, k, theme));
    if (angle) {
      const previous = MG.layerProps(placement, lt - angle / 360 / k.meta.fps, k, theme);
      pose.push(previous.x, previous.y);
    }
    return pose;
  };
  return {
    doc: { ...rest, props, anim, ...(clock ? { from } : {}) },
    pose: path?.length || placement.anim.length ? at : at(start),
  };
}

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
function groupKeys(k: Compiled, g: CompiledGroup, o: Keying, theme: string) {
  const edges = [...new Set(g.layers.flatMap((l) => (l.endFrame < g.endFrame ? [l.startFrame, l.endFrame] : [l.startFrame])))].sort((a, b) => a - b);
  const windows = new Map<number, (t: number) => string>();
  const cardIds = new Set(g.layers.flatMap((l) => (l.card ? [l.card] : [])));
  const camera = spaceOf(k, g).camera;
  const shutter = camera?.props.motionBlur || camera?.anim.some((s) => s.prop === 'motionBlur');
  const layers = new Map(
    g.layers.map((l) => {
      // A camera shutter samples another camera and projects a second pose. Cards read the resting pose as well as
      // the current pose. Keep the entire source for these and any unaudited kinds of element.
      const simple = ['shape', 'text', 'image', 'composition', 'code'].includes(l.type) && !shutter && !l.card && !cardIds.has(l.id);
      return [l, layerKey(l, g, k, theme, simple)];
    }),
  );
  const { start: _a, end: _b, startFrame: _c, endFrame: _d, index: _e, children: _f, transform: _transform, layers: _layers, ...paint } = g;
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
      const plans = selected.map((l) => layers.get(l)!);
      const parts = [paint, plans.map((p) => p.doc), ...(o.extra?.(group) ?? [])];
      if (placed || (partial && structural)) parts.push(order);
      if (focus) parts.push(focus);
      const base = o.hash(parts);
      const poses = plans.map((p) => (typeof p.pose === 'function' ? undefined : p.pose));
      const moving = plans.flatMap((p, i) => (typeof p.pose === 'function' ? [{ i, at: p.pose }] : []));
      if (moving.length) {
        let last: string | undefined;
        key = (t) => {
          let changed = false;
          for (const { i, at } of moving) {
            const next = at(t);
            const prev = poses[i];
            if (!prev || next.some((v, j) => v !== prev[j])) {
              changed = true;
              poses[i] = next;
            }
          }
          if (changed || last === undefined) last = o.hash([base, poses]);
          return last;
        };
      } else {
        const fixed = o.hash([base, poses]);
        key = () => fixed;
      }
      windows.set(lo, key);
    }
    return key(frame / k.meta.fps);
  };
}

// Frame keys kept across compiled snapshots, by a signature of one stretch of the root timeline between element
// edges. A signature names everything the stretch's keys read, so equal signatures give equal keys. Only a flat
// composition (one group, no nested composition, no transition compositor) takes part; any other evaluates as before.
const REUSE_VERSION = 1;
const REUSE_FRAMES = 200_000;
const reused = new Map<string, Map<number, string>>();
let reusedFrames = 0;

function windowReuse(c: Compiled, o: Keying, theme: string) {
  if (c.presentation || c.groups.length !== 1 || Object.keys(c.nested ?? {}).length) return null;
  const g = c.groups[0]!;
  // A camera reads elements outside the stretch (focus, shutter). Keep evaluating every frame.
  if (g.camera) return null;
  const { layers, ...rest } = g;
  // groupKeys reads every element's kind, stacking and card links, wherever it shows. They belong to every stretch.
  const shape = layers.map((l) => [l.id, l.type, !!l.fixed, l.card ?? null]);
  const root = o.hash([REUSE_VERSION, o.head, theme, o.codeScale ?? null, c.frames, c.meta, c.tokens, c.doc.components ?? null, rest, shape]);
  const cuts = [...new Set([0, c.frames, ...layers.flatMap((l) => [l.startFrame, l.endFrame])])].filter((n) => n >= 0 && n <= c.frames).sort((a, b) => a - b);
  const sigs = new Map<number, string>();
  const windowOf = (n: number) => {
    let lo = 0,
      hi = cuts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (cuts[mid]! <= n) lo = mid;
      else hi = mid - 1;
    }
    let sig = sigs.get(lo);
    if (sig === undefined) {
      const a = cuts[lo]!,
        b = cuts[lo + 1] ?? c.frames;
      // The stretch is cut at every element edge, so the elements live at its first frame are live throughout.
      // As in groupKeys, the elements their cards name are drawn with them.
      const t = a / c.meta.fps;
      const shown = layers.filter((l) => MG.layerLive(l, g, t));
      const cards = new Set(shown.flatMap((l) => (l.card ? [l.card] : [])));
      const live = cards.size ? layers.filter((l) => cards.has(l.id) || MG.layerLive(l, g, t)) : shown;
      sig = o.hash([root, a, b, live, ...(o.extra?.({ ...g, layers: live }) ?? [])]);
      sigs.set(lo, sig);
    }
    return sig;
  };
  return {
    get: (n: number) => reused.get(windowOf(n))?.get(n),
    set(n: number, v: string) {
      const sig = windowOf(n);
      let keys = reused.get(sig);
      if (!keys) {
        reused.set(sig, (keys = new Map()));
      } else {
        // Most recently used last.
        reused.delete(sig);
        reused.set(sig, keys);
      }
      if (!keys.has(n)) reusedFrames++;
      keys.set(n, v);
      for (const [old, frames] of reused) {
        if (reusedFrames <= REUSE_FRAMES || old === sig) break;
        reusedFrames -= frames.size;
        reused.delete(old);
      }
    },
  };
}
/** Forget the keys kept across snapshots (tests compare against a cold evaluation). */
export function forgetReusedFrameKeys() {
  reused.clear();
  reusedFrames = 0;
}

export function frameKeyer(c: Compiled, o: Keying): (n: number) => string {
  const keyers = new Map<Compiled, (n: number) => string>();
  const open = new Set<Compiled>();
  const theme = o.theme || c.meta.theme;
  const keyer = (k: Compiled): ((n: number) => string) => {
    k = k.presentation ?? k;
    const known = keyers.get(k);
    if (known) return known;
    const kfps = k.meta.fps;
    const hashes = new Map(k.groups.map((s) => [s.id, groupKeys(k, s, o, theme)]));
    const head = k === (c.presentation ?? c) ? o.head : o.nestedHead(k);
    const memo = new Map<number, string>();
    // An inline composition's placement is sampled on its own clock. Its first keyframe can leave an initial
    // stretch at the identity: those frames still match a bake made before the transform existed.
    const placement = (g: CompiledGroup, lt: number) =>
      g.transform ? placementKey(MG.layerProps(g.transform, lt, k, theme), k.meta.width, k.meta.height) : [];
    const nestedLayers = new Map(k.groups.map((g) => [g, g.layers.filter((l) => l.type === 'composition' || (o.codeScale && l.type === 'code'))]));
    const layerKeys = (g: CompiledGroup, t: number) =>
      nestedLayers.get(g)!.flatMap((l) => {
        if (o.codeScale && l.type === 'code' && MG.layerLive(l, g, t)) return [[l.id, 'codeScale', o.codeScale]];
        const child = l.type === 'composition' ? k.nested?.[String(l.props.composition)] : undefined;
        if (!child || !MG.layerLive(l, g, t)) return [];
        const own = t - l.start;
        const p = onCard(l, MG.layerProps(l, own, k, theme), g.layers, (m) => MG.layerProps(m, t - m.start, k, theme));
        if (hiddenByProps(p)) return [];
        const ct = MG.nestedTime(p, own, child);
        if (ct === null) return [];
        // Older keys looked up the child's frame using the element's resting time controls.
        return [[l.id, 'nested-frame-v2', open.has(child) ? l.props.composition : keyer(child)(Math.round(ct * child.meta.fps))]];
      });
    const across = k === c ? windowReuse(c, o, theme) : null;
    const key = (n: number) => {
      let v = memo.get(n) ?? across?.get(n);
      if (v === undefined) {
        open.add(k);
        const t = n / kfps;
        v = o.hash([
          head,
          MG.groupsAt(k, t).map((x) => [
            hashes.get(x.group.id)!(n),
            layerKeys(x.group, t),
            x.group.index,
            Math.round(x.lt * kfps),
            x.pin,
            x.inType,
            x.pout,
            x.outType,
            ...placement(x.group, x.lt),
          ]),
        ]);
        open.delete(k);
        memo.set(n, v);
        across?.set(n, v);
      } else memo.set(n, v);
      return v;
    };
    keyers.set(k, key);
    return key;
  };
  return keyer(c);
}
