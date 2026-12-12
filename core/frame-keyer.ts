// A composition's frame keys (ops/frame-keys.ts for the render cache, core/bake-key.ts for baked preview frames): a
// frame's key names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
// Pure: the caller brings the hash, the key of everything every frame shares (head) and what a group's files stamp.
import * as MG from './core.ts';
import { focusRefs, hiddenByProps, onCard, spaceOf } from './depth.ts';
import { placementKey } from './placement.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from './types.ts';
import { drawnMeta } from './labels.ts';

// The stage reads these properties from layerProps for placement. Keep the static document and
// the evaluated values separate so a long track (or a Code page) is never serialized per frame.
const poseProps = new Set(['x', 'y', 'scale', 'anchorX', 'anchorY']);
const poseOf = (p: CompiledLayer['props']) => [p.x, p.y, p.scale, p.anchorX, p.anchorY];
// The properties that map an element's time to its source's (core.ts nestedTime, runtime/preview-clips.ts). A
// composition's frame key names the nested frame it shows (frameKeyer layerKeys); a video's names its source frame
// (placementOf). Neither needs them in its document, so trimming an edge or moving `in` keeps every frame that still
// shows the same source frame.
const TIMING: Partial<Record<string, readonly string[]>> = {
  video: ['in', 'start', 'rate'],
  composition: ['in', 'start', 'rate', 'loop', 'hold'],
};
const pick = (o: CompiledLayer['props'], keys: readonly string[]): CompiledLayer['props'] =>
  Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]!]));

/** A plain element's evaluated placement at film time t, with the earlier sample motion blur measures (and a video's
 * source frame), and whether it changes with time at all. layerKey hashes it per frame; groupKeys and windowReuse
 * compare it across snapshots, by `inputs`: everything it reads besides time, tokens, theme and frame rate. */
function placementOf(l: CompiledLayer, k: Compiled, theme: string) {
  const { x, y, scale, anchorX, anchorY } = l.props;
  const timed = l.type === 'video' ? TIMING.video! : undefined;
  const timing = timed && { ...l, props: pick(l.props, timed), anim: l.anim.filter((s) => timed.includes(s.prop)) };
  const angle = l.motionBlur === true ? 180 : Number(l.motionBlur) || 0;
  // layerProps builds an evaluation plan for its input. Restrict that plan to the five
  // properties being sampled; other tracks already have their full source in the window key.
  const placement = { ...l, props: { x, y, scale, anchorX, anchorY }, anim: l.anim.filter((s) => poseProps.has(s.prop)) };
  const at = (t: number) => {
    const lt = t - l.start;
    const pose = poseOf(MG.layerProps(placement, lt, k, theme));
    if (angle) {
      const previous = MG.layerProps(placement, lt - angle / 360 / k.meta.fps, k, theme);
      pose.push(previous.x, previous.y);
    }
    if (timing) {
      // runtime/preview-clips.ts paint: the decoded frame of the clip conformed to this composition's rate.
      const p = MG.layerProps(timing, lt, k, theme);
      const src = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
      pose.push(Math.floor(src * k.meta.fps + 1e-6));
    }
    return pose;
  };
  const inputs = [l.start, x, y, scale, anchorX, anchorY, placement.anim, l.path ?? null, ...(timing ? [timing.props, timing.anim] : [])];
  return { at, moving: !!(l.path?.length || placement.anim.length || timing), inputs };
}

function layerKey(l: CompiledLayer, g: CompiledGroup, k: Compiled, theme: string, sample: boolean) {
  const { start, end: _end, startFrame, endFrame, ...doc } = l;
  const from = startFrame - g.startFrame;
  if (!sample) return { doc: { ...doc, from, to: endFrame - g.startFrame } };

  const timed = TIMING[l.type] ?? [];
  const { x: _x, y: _y, scale: _s, anchorX: _ax, anchorY: _ay, ...placed } = l.props;
  const props = Object.fromEntries(Object.entries(placed).filter(([p]) => !timed.includes(p)));
  const anim = l.anim.filter((s) => !poseProps.has(s.prop) && !timed.includes(s.prop));
  const { path: _path, anim: _anim, props: _props, ...rest } = doc;
  // Plain shapes and pictures only read their local time through their pose. A move or trim
  // is already identified by membership in the visible window and the pose at this time.
  // Other tracks and clocks (Code seeks, text carets, idle bob) still need their origin. Source time is keyed per
  // frame instead (TIMING).
  // runtime.motionBlur measures the layer's displacement since the shutter opened, including
  // fractions of a frame. Include this sample even for reduced-motion previews (safe extra misses).
  const clock = anim.length || l.idle || l.type === 'code' || (l.type === 'text' && (l.typing || props.caret || props.split));
  const { at, moving } = placementOf(l, k, theme);
  return {
    doc: { ...rest, props, anim, ...(clock ? { from } : {}) },
    pose: moving ? at : at(start),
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

const sampled = (l: CompiledLayer, cardIds: Set<string>) =>
  ['shape', 'text', 'image', 'video', 'composition', 'code'].includes(l.type) && !l.card && !cardIds.has(l.id);

/** A group's visible elements change at their start and end frames. Hash their documents and file stamps once per
 * such window, even when the playhead visits its frames out of order. */
/** `reuse` false: the caller keeps whole frame keys across snapshots instead (windowReuse). */
function groupKeys(k: Compiled, g: CompiledGroup, o: Keying, theme: string, reuse: boolean) {
  const edges = [...new Set(g.layers.flatMap((l) => (l.endFrame < g.endFrame ? [l.startFrame, l.endFrame] : [l.startFrame])))].sort((a, b) => a - b);
  type Window = { key: (t: number) => string; sig: string; keys: Map<number, string>; prev?: Placed; changed: [Pose, Pose][]; misses: number };
  const windows = new Map<number, Window>();
  const env = o.hash([REUSE_VERSION, theme, k.tokens, k.meta.fps]);
  // A kept placement evaluates with the snapshot's tokens and clock only, so it holds no compiled snapshot alive.
  const clock = { meta: k.meta, tokens: k.tokens } as Compiled;
  const cardIds = new Set(g.layers.flatMap((l) => (l.card ? [l.card] : [])));
  const camera = spaceOf(k, g).camera;
  const shutter = camera?.props.motionBlur || camera?.anim.some((s) => s.prop === 'motionBlur');
  const layers = new Map(
    g.layers.map((l) => {
      // A camera shutter samples another camera and projects a second pose. Cards read the resting pose as well as
      // the current pose. Keep the entire source for these and any unaudited kinds of element.
      const simple = sampled(l, cardIds) && !shutter;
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
    let w = windows.get(lo);
    if (w === undefined) {
      let key: (t: number) => string;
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
        key = (t: number) => {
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
      if (!reuse) {
        windows.set(lo, (w = { key, sig: '', keys: new Map(), changed: [], misses: 0 }));
        return key(frame / k.meta.fps);
      }
      // What the value reads beyond base: each sampled element's placement source.
      const places = selected.map((l, i) => {
        if (plans[i]!.pose === undefined) return null;
        return o.hash(placementOf(l, clock, theme).inputs);
      });
      const sig = o.hash([env, base, places]);
      const anchor = o.hash([env, base]);
      // Windows with the same documents share an anchor (the stretches before and after a short element, say). The
      // first of them in a new snapshot replaces the anchor's entry; the others still compare with the one it replaced.
      const last = placedBy.get(anchor);
      const prev = last?.sig === sig ? last.before : last;
      const evaluators = selected.map((l, i) => (places[i] === null ? null : placementOf(l, clock, theme).at));
      const changed: [Pose, Pose][] = [];
      if (prev && prev.sig !== sig)
        places.forEach((p, i) => {
          if (p !== prev.places[i]) changed.push([prev.poses[i]!, evaluators[i]!]);
        });
      w = { key, sig, keys: keysOf(sig), prev: prev && prev.sig !== sig ? prev : undefined, changed, misses: 0 };
      placedBy.delete(anchor);
      placedBy.set(anchor, last?.sig === sig ? last : { sig, places, poses: evaluators, keys: w.keys, before: last && { ...last, before: undefined } });
      for (const [old] of placedBy) {
        if (placedBy.size <= PLACED_WINDOWS) break;
        placedBy.delete(old);
      }
      windows.set(lo, w);
    }
    if (!reuse) return w.key(frame / k.meta.fps);
    let v = w.keys.get(frame);
    if (v === undefined) {
      const t = frame / k.meta.fps;
      const old = w.prev?.keys.get(frame);
      if (old !== undefined && placedAgain(w, t)) {
        placedHits++;
        v = old;
      } else v = w.key(t);
    }
    remember(w.sig, w.keys, frame, v);
    return v;
  };
}

// A group's keys kept across compiled snapshots. Within a window, groupKeys hashes the window's documents (base) and
// the evaluated poses of its plainly sampled elements. That value depends on nothing else: the base string itself,
// each sampled element's placement source (its pose properties, pose keyframes, path and start), the tokens, theme
// and frame rate, and the time. Equal signatures of those give equal values in any composition, nested or not, under
// any camera or transition: everything else a frame shows is hashed per frame around it.
//
// When only placements changed since the last snapshot with the same base, a frame whose evaluated poses are equal
// for every changed element keeps its earlier value: one keyframe moved on an element that spans the film re-keys
// the frames it moves, not the film.
const REUSE_VERSION = 1;
const REUSE_FRAMES = 200_000;
const PLACED_WINDOWS = 4096;
type Pose = (t: number) => unknown[];
const reused = new Map<string, Map<number, string>>();
let reusedFrames = 0;
type Placed = { sig: string; places: (string | null)[]; poses: (Pose | null)[]; keys: Map<number, string>; before?: Placed };
const placedBy = new Map<string, Placed>();
let placedHits = 0;

function keysOf(sig: string) {
  let keys = reused.get(sig);
  if (!keys) reused.set(sig, (keys = new Map()));
  return keys;
}

function remember(sig: string, keys: Map<number, string>, n: number, v: string) {
  // Most recently used last.
  reused.delete(sig);
  reused.set(sig, keys);
  if (!keys.has(n)) reusedFrames++;
  keys.set(n, v);
  for (const [old, frames] of reused) {
    if (reusedFrames <= REUSE_FRAMES || old === sig) break;
    reusedFrames -= frames.size;
    reused.delete(old);
  }
}

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);
// After this many differing frames in a row a window stops comparing placements: an edit that moves the rest of the
// window evaluates each pose once, not three times. Stopping early only computes keys that could have been kept.
const MISSES = 8;
/** Every changed element is placed at t as it was before the edit. */
function placedAgain(w: { prev?: unknown; changed: [Pose, Pose][]; misses: number }, t: number) {
  if (w.changed.every(([before, now]) => same(before(t), now(t)))) {
    w.misses = 0;
    return true;
  }
  if (++w.misses >= MISSES) w.prev = undefined;
  return false;
}

// Whole frame keys kept across compiled snapshots, by a signature of one stretch of the root timeline between element
// edges. A signature names everything the stretch's keys read, so equal signatures give equal keys. Only a flat
// composition (one group, no nested composition, no transition compositor, no camera) takes part: it skips the
// per-frame hash around the group keys as well. Any other composition reuses its group keys (above).
//
// A stretch also has a signature without the placement of its plainly sampled elements (layerKey hashes their pose per
// frame, not their keyframes). When only placements changed since the last snapshot with that signature, a frame
// whose evaluated poses are equal for every changed element keeps its earlier key: one keyframe moved on an element
// that spans the film re-keys the frames it moves, not the film.
const FRAME_REUSE_VERSION = 2;
const frameKeysBy = new Map<string, Map<number, string>>();
let frameKeysKept = 0;
type FramePlaced = { sig: string; poses: Map<string, { sig: string; at: Pose }>; keys: Map<number, string> };
const framePlacedBy = new Map<string, FramePlaced>();

function frameKeysOf(sig: string) {
  let keys = frameKeysBy.get(sig);
  if (!keys) frameKeysBy.set(sig, (keys = new Map()));
  return keys;
}

function windowReuse(c: Compiled, o: Keying, theme: string) {
  if (c.presentation || c.groups.length !== 1 || Object.keys(c.nested ?? {}).length) return null;
  const g = c.groups[0]!;
  // A camera reads elements outside the stretch (focus, shutter). Keep evaluating every frame.
  if (g.camera) return null;
  const { layers, ...rest } = g;
  // groupKeys reads every element's kind, stacking and card links, wherever it shows. They belong to every stretch.
  const shape = layers.map((l) => [l.id, l.type, !!l.fixed, l.card ?? null]);
  const root = o.hash([FRAME_REUSE_VERSION, o.head, theme, o.codeScale ?? null, c.frames, drawnMeta(c.meta), c.tokens, c.doc.components ?? null, rest, shape]);
  const cardIds = new Set(layers.flatMap((l) => (l.card ? [l.card] : [])));
  // A kept placement evaluates with the snapshot's tokens and clock only, so it holds no compiled snapshot alive.
  const clock = { meta: c.meta, tokens: c.tokens } as Compiled;
  const cuts = [...new Set([0, c.frames, ...layers.flatMap((l) => [l.startFrame, l.endFrame])])].filter((n) => n >= 0 && n <= c.frames).sort((a, b) => a - b);
  type Window = { sig: string; keys: Map<number, string>; prev?: FramePlaced; changed: [Pose, Pose][]; misses: number };
  const windows = new Map<number, Window>();
  const windowOf = (n: number) => {
    let lo = 0,
      hi = cuts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (cuts[mid]! <= n) lo = mid;
      else hi = mid - 1;
    }
    let w = windows.get(lo);
    if (w === undefined) {
      const a = cuts[lo]!,
        b = cuts[lo + 1] ?? c.frames;
      // The stretch is cut at every element edge, so the elements live at its first frame are live throughout.
      // As in groupKeys, the elements their cards name are drawn with them.
      const t = a / c.meta.fps;
      const shown = layers.filter((l) => MG.layerLive(l, g, t));
      const cards = new Set(shown.flatMap((l) => (l.card ? [l.card] : [])));
      const live = cards.size ? layers.filter((l) => cards.has(l.id) || MG.layerLive(l, g, t)) : shown;
      const extra = o.extra?.({ ...g, layers: live }) ?? [];
      const sig = o.hash([root, a, b, live, ...extra]);
      const poses = new Map<string, { sig: string; at: Pose }>();
      const unplaced = live.map((l) => {
        if (!sampled(l, cardIds)) return l;
        const { x: _x, y: _y, scale: _s, anchorX: _ax, anchorY: _ay, ...props } = l.props;
        const { path: _path, anim, start: _start, ...doc } = l;
        const placed = placementOf(l, clock, theme);
        // A video's timing stays in its document here as well as in its placement inputs: a trim compares as a change.
        poses.set(l.id, { sig: o.hash(placed.inputs), at: placed.at });
        return { ...doc, props, anim: anim.filter((s) => !poseProps.has(s.prop)) };
      });
      const base = o.hash([root, a, b, unplaced, ...extra]);
      const prev = framePlacedBy.get(base);
      const changed: Window['changed'] = [];
      if (prev && prev.sig !== sig) {
        for (const [id, p] of poses) {
          const q = prev.poses.get(id)!;
          if (q.sig !== p.sig) changed.push([q.at, p.at]);
        }
      }
      w = { sig, keys: frameKeysOf(sig), prev: prev && prev.sig !== sig ? prev : undefined, changed, misses: 0 };
      framePlacedBy.delete(base);
      framePlacedBy.set(base, { sig, poses, keys: w.keys });
      for (const [old] of framePlacedBy) {
        if (framePlacedBy.size <= PLACED_WINDOWS) break;
        framePlacedBy.delete(old);
      }
      windows.set(lo, w);
    }
    return w;
  };
  const set = (n: number, v: string) => {
    const { sig } = windowOf(n);
    const keys = frameKeysOf(sig);
    // Most recently used last.
    frameKeysBy.delete(sig);
    frameKeysBy.set(sig, keys);
    if (!keys.has(n)) frameKeysKept++;
    keys.set(n, v);
    for (const [old, frames] of frameKeysBy) {
      if (frameKeysKept <= REUSE_FRAMES || old === sig) break;
      frameKeysKept -= frames.size;
      frameKeysBy.delete(old);
      for (const [base, p] of framePlacedBy) if (p.sig === old) framePlacedBy.delete(base);
    }
  };
  return {
    get(n: number) {
      const w = windowOf(n);
      const hit = w.keys.get(n);
      if (hit !== undefined || !w.prev) return hit;
      const old = w.prev.keys.get(n);
      if (old === undefined) return undefined;
      const t = n / c.meta.fps;
      if (!placedAgain(w, t)) return undefined;
      placedHits++;
      set(n, old);
      return old;
    },
    set,
  };
}
/** How many frames kept their key through an equal placement (tests check the path is taken). */
export const placementReuses = () => placedHits;

/** Forget the keys kept across snapshots (tests compare against a cold evaluation). */
export function forgetReusedFrameKeys() {
  frameKeysBy.clear();
  framePlacedBy.clear();
  frameKeysKept = 0;
  reused.clear();
  placedBy.clear();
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
    const across = k === c ? windowReuse(c, o, theme) : null;
    const hashes = new Map(k.groups.map((s) => [s.id, groupKeys(k, s, o, theme, !across)]));
    const head = k === (c.presentation ?? c) ? o.head : o.nestedHead(k);
    const memo = new Map<number, string>();
    // An inline composition's placement is sampled on its own clock. Its first keyframe can leave an initial
    // stretch at the identity: those frames still match a bake made before the transform existed.
    const placement = (g: CompiledGroup, lt: number) =>
      g.transform ? placementKey(MG.layerProps(g.transform, lt, k, theme), k.meta.width, k.meta.height) : [];
    const nestedLayers = new Map(k.groups.map((g) => [g, g.layers.filter((l) => l.type === 'composition' || (o.codeScale && l.type === 'code'))]));
    const layerKeys = (g: CompiledGroup, t: number) =>
      nestedLayers.get(g)!.flatMap((l): unknown[][] => {
        if (o.codeScale && l.type === 'code' && MG.layerLive(l, g, t)) return [[l.id, 'codeScale', o.codeScale]];
        const child = l.type === 'composition' ? k.nested?.[String(l.props.composition)] : undefined;
        if (!child || !MG.layerLive(l, g, t)) return [];
        const own = t - l.start;
        const p = onCard(l, MG.layerProps(l, own, k, theme), g.layers, (m) => MG.layerProps(m, t - m.start, k, theme));
        if (hiddenByProps(p)) return [];
        const ct = MG.nestedTime(p, own, child);
        if (ct === null) return [];
        // Older keys looked up the child's frame using the element's resting time controls.
        return [[l.id, 'nested-frame-v2', open.has(child) ? [l.props.composition, ct] : keyer(child)(Math.round(ct * child.meta.fps))]];
      });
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
