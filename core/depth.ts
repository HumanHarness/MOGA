// Depth space: a composition whose camera has a lens draws its elements in perspective. Every element stays flat and
// faces the camera; its z (px, 0 = life size when the camera is at z 0, larger = nearer, as CSS and three.js count it)
// sets how big it is drawn,
// where it sits, what is in front of it and how far out of focus it is. A group marked `space: "shared"` puts its
// elements into the space it is in, so an element of the outer composition can pass between them.
import { keyedAt, layerProps, layersOf, clamp, layerLive, duration, resolve } from './core.ts';
import type { Compiled, CompiledGroup, CompiledLayer, CompiledSegment, Value } from './types.ts';

/** A camera at one moment. lens 0 is the flat camera (2D pan and zoom, z only orders and blurs). */
export type Cam = { x: number; y: number; zoom: number; focus: number; aperture: number; z: number; lens: number; roll?: number; shutter?: number };
export const NO_CAM: Cam = { x: 0, y: 0, zoom: 1, focus: 0, aperture: 0, z: 0, lens: 0 };

/** Where an element at (x, y, z) lands on a W × H frame: its distance from the eye, its scale, its centre on screen. */
export type Projected = { d: number; s: number; sx: number; sy: number };
export function project(x: number, y: number, z: number, cam: Cam, W: number, H: number): Projected {
  const d = cam.lens + cam.z - z;
  const s = (cam.lens / d) * cam.zoom;
  // a camera rolled clockwise by roll degrees sees the world turned the other way about the frame's centre
  const a = (-(cam.roll || 0) * Math.PI) / 180,
    dx = (x - cam.x) * s,
    dy = (y - cam.y) * s;
  return { d, s, sx: W / 2 + dx * Math.cos(a) - dy * Math.sin(a), sy: H / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
}

/** Nearer than this share of the lens an element has passed the camera and is not drawn; it fades out on the way. */
const NEAR = 0.05,
  FADE = 0.25;
/** How much of an element still shows at distance d (0: passed the camera). */
export const nearFade = (d: number, lens: number): number => clamp((d - NEAR * lens) / ((FADE - NEAR) * lens));

/** The largest depth-of-field blur, px on screen: past it a filter costs more than it shows. */
const MAX_BLUR = 120;
/**
 * Depth-of-field blur in screen px, as a lens draws it (the circle of confusion grows with |1/d − 1/d_focus|):
 * aperture is the blur of something infinitely far when the focus is at life size (z = camera z), so a thing rushing
 * past the camera melts into a large soft shape and the far ground softens a little.
 */
export function lensBlur(d: number, cam: Cam): number {
  const dF = cam.lens + cam.z - cam.focus;
  if (d <= 0 || dF <= 0) return MAX_BLUR;
  return Math.min(MAX_BLUR, cam.aperture * cam.lens * Math.abs(1 / d - 1 / dF));
}

/** The CSS z-index that draws nearer things over farther ones (ties keep the document order). */
export const depthIndex = (d: number): string => String(Math.max(1, 10_000_000 - Math.round(d * 10)));

/** A focus that names an element ("@hero") follows that element's z. */
export const FOCUS_REF = /^@(.+)$/;
const refOf = (v: unknown): string | null => (typeof v === 'string' ? (FOCUS_REF.exec(v)?.[1] ?? null) : null);

/** Every element a camera's focus names, with where it names it. */
export function focusRefs(cam: CompiledLayer): { id: string; field: string }[] {
  const out: { id: string; field: string }[] = [];
  const id = refOf(cam.props.focus);
  if (id) out.push({ id, field: 'props.focus' });
  cam.anim.forEach((s, i) => {
    if (s.prop !== 'focus') return;
    for (const k of ['from', 'to'] as const) {
      const r = refOf(s[k]);
      if (r) out.push({ id: r, field: `anim[${i}].${k}` });
    }
  });
  return out;
}

/** An element's z at absolute time t (held at its first value before it starts and its last after it ends). */
export function zAt(c: Compiled, id: string, t: number): number | undefined {
  const l = layersOf(c).find((x) => x.id === id || x.name === id);
  if (!l) return undefined;
  return Number(layerProps(l, clamp(t, l.start, l.end) - l.start, c).z) || 0;
}

/**
 * The camera's props at its own time lt (absolute time t): a focus written "@id" is that element's z at t, so a pull
 * from "@title" to "@hero" moves the focus from wherever the title is to wherever the hero is, and then follows it.
 */
export function cameraProps(cam: CompiledLayer, lt: number, t: number, c: Compiled, theme?: string): Record<string, any> {
  if (!focusRefs(cam).length) return layerProps(cam, lt, c, theme);
  const z = (v: Value | undefined): Value | undefined => {
    const id = refOf(v);
    return id === null ? v : (zAt(c, id, t) ?? 0);
  };
  // the camera's other props as they are (layerProps keeps what it works out per layer), its focus with each named
  // element's z put in
  const out = layerProps(cam, lt, c, theme);
  const segs = cam.anim.filter((s) => s.prop === 'focus').map((s): CompiledSegment => ({ ...s, from: z(s.from), to: z(s.to)! }));
  const base = z(cam.props.focus as Value)!;
  out.focus = segs.length ? keyedAt(segs, base, lt, c.tokens, theme || c.meta.theme) : resolve(base, c.tokens, theme || c.meta.theme);
  return out;
}

/** A camera from its props. */
export const camOf = (p: Record<string, any>): Cam => ({
  x: +p.x,
  y: +p.y,
  zoom: +p.zoom || 1,
  focus: +p.focus || 0,
  aperture: +p.aperture || 0,
  z: +p.z || 0,
  lens: Math.max(0, +p.lens || 0),
  ...(+p.roll ? { roll: +p.roll } : {}),
  ...(+p.motionBlur ? { shutter: +p.motionBlur } : {}),
});

/** The group whose camera a group is seen through: itself, or for a shared group the space it shares. */
export function spaceOf(c: Compiled, g: CompiledGroup): CompiledGroup {
  let s = g;
  while (s.shared && s.parent !== null) s = c.groups.find((x) => x.id === s.parent)!;
  return s;
}

/** What the data rules say about a depth space: a focus on an element that is not there, a card that is not there,
 * and a shared group that asks for what only a frame of its own draws (its camera, ground, transition or an adjustment). */
export function depthIssues(c: Compiled): { rule: string; layer?: string; message: string; fix: string }[] {
  const out: { rule: string; layer?: string; message: string; fix: string }[] = [];
  const ids = new Set(layersOf(c).flatMap((l) => [l.id, ...(l.name ? [l.name] : [])]));
  for (const g of c.groups) {
    for (const r of g.camera ? focusRefs(g.camera) : [])
      if (!ids.has(r.id))
        out.push({
          rule: 'depth/focus-unknown',
          ...(g.id ? { layer: g.id } : {}),
          message: `camera ${r.field} follows "@${r.id}", which is no element here`,
          fix: 'Name an element of this composition (its id or name), or give focus a z.',
        });
    const here = new Map(g.layers.map((l) => [l.id, l]));
    for (const l of g.layers)
      if (l.card && (l.card === l.id || !here.has(l.card) || here.get(l.card)!.card))
        out.push({
          rule: 'depth/card-unknown',
          layer: l.id,
          message: `is on card "${l.card}", which ${l.card === l.id ? 'is itself' : here.has(l.card) ? 'is on a card itself' : 'is no other element of its group'}`,
          fix: 'Name the element that is the card (its background, most often), in the same group and on no card itself.',
        });
    if (!g.shared) continue;
    const lost = [
      g.camera && 'camera',
      g.background && 'background',
      g.transition && 'transition',
      g.layers.some((l) => l.type === 'adjustment') && 'adjustment element',
    ].filter(Boolean);
    if (lost.length)
      out.push({
        rule: 'depth/shared-look',
        layer: g.id,
        message: `shares the space it is in, so its ${lost.join(', ')} ${lost.length > 1 ? 'are' : 'is'} not drawn`,
        fix: 'Move it to the composition whose space it shares, or give this one a frame of its own again (edit_elements space "flat").',
      });
  }
  return out;
}

/** The share of the frame an element must cover to count as content a viewer looks for, and the blur (screen px) past
 * which it no longer reads. */
const CONTENT_AREA = 0.02,
  READABLE_BLUR = 4;
/**
 * Spans of a depth space with an aperture where everything on screen is out of focus: something large enough to be the
 * subject is in the frame, and none of it is near the focus (a focus left on an element that has gone, or on one far
 * from the shot). Sampled every quarter second, on the top-level camera.
 */
export function focusIssues(c: Compiled): { from: number; to: number; focus: number }[] {
  const out: { from: number; to: number; focus: number }[] = [];
  const W = c.meta.width,
    H = c.meta.height,
    len = duration(c);
  for (const g of c.groups) {
    if (!g.camera || g.parent !== null) continue;
    let from = -1,
      focus = 0;
    const flush = (t: number) => {
      if (from >= 0 && t - from >= 0.25) out.push({ from, to: t, focus });
      from = -1;
    };
    for (let t = 0; t < len; t += 0.25) {
      const cam = camOf(cameraProps(g.camera, t, t, c));
      let seen = 0,
        sharp = 0;
      if (cam.lens && cam.aperture)
        for (const l of g.layers) {
          if (l.fixed || !layerLive(l, g, t)) continue;
          const p = layerProps(l, t - l.start, c);
          if (Number(p.opacity ?? 1) < 0.05 || p.points || !(Number(p.w) > 0)) continue;
          const q = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H);
          if (q.d <= cam.lens * 0.25) continue;
          const k = q.s * (Number(p.scale) || 1),
            w = Number(p.w) * k,
            h = (Number(p.h) || 0) * k;
          if (q.sx + w / 2 < 0 || q.sx - w / 2 > W || q.sy + h / 2 < 0 || q.sy - h / 2 > H) continue;
          // anything sharp counts (the small thing the camera follows); only content of some size makes a shot to read
          if (lensBlur(q.d, cam) <= READABLE_BLUR) sharp++;
          if (w * h >= W * H * CONTENT_AREA) seen++;
        }
      if (seen && !sharp) {
        if (from < 0) [from, focus] = [t, cam.focus];
      } else flush(t);
    }
    flush(len);
  }
  return out;
}

// A line in depth: a shape whose `points` ([x, y, z] each, from the element's own x, y, z) is a stroke through the
// space, drawn in pieces so each piece sits at its own depth: it passes behind a card and comes out in front of another.
/** Points along a smooth curve through pts (Catmull-Rom), several per span. */
function smooth(pts: number[][]): number[][] {
  if (pts.length < 3) return pts;
  const out: number[][] = [pts[0]!];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)]!,
      b = pts[i]!,
      c = pts[i + 1]!,
      d = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let k = 1; k <= SPAN; k++) {
      const t = k / SPAN,
        t2 = t * t,
        t3 = t2 * t;
      out.push(
        [0, 1, 2].map(
          (j) => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * t + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t2 + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t3),
        ),
      );
    }
  }
  return out;
}
const SPAN = 12,
  PIECE = 60,
  MAX_PIECES = 96;
/** A line's points as numbers ([x, y, z], z 0 when left out), or null when it is not a line of two points or more. */
export function linePoints(v: unknown): number[][] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const pts = v.map((p) => (Array.isArray(p) ? [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0] : null));
  return pts.every(Boolean) ? (pts as number[][]) : null;
}
/**
 * The pieces a line through pts (world px) is drawn in: about PIECE px of its length each, always as many for one line,
 * and of each the part between drawStart and drawStart + draw (0–1 of the whole length), or null where none of it shows.
 */
export function linePieces(pts: number[][], draw = 1, drawStart = 0): (number[][] | null)[] {
  const all = smooth(pts);
  const at = [0];
  for (let i = 1; i < all.length; i++) at.push(at[i - 1]! + Math.hypot(...[0, 1, 2].map((j) => all[i]![j]! - all[i - 1]![j]!)));
  const L = at[at.length - 1]!;
  const n = Math.max(1, Math.min(MAX_PIECES, Math.ceil(L / PIECE)));
  const from = clamp(drawStart) * L,
    to = clamp(drawStart + draw) * L;
  const point = (s: number): number[] => {
    let i = 1;
    while (i < at.length - 1 && at[i]! < s) i++;
    const u = at[i]! > at[i - 1]! ? (s - at[i - 1]!) / (at[i]! - at[i - 1]!) : 0;
    return [0, 1, 2].map((j) => all[i - 1]![j]! + (all[i]![j]! - all[i - 1]![j]!) * clamp(u));
  };
  return Array.from({ length: n }, (_, k) => {
    const a = Math.max(from, (k / n) * L),
      b = Math.min(to, ((k + 1) / n) * L);
    if (b - a < 1e-6) return null;
    return [point(a), ...all.filter((_, i) => at[i]! > a && at[i]! < b), point(b)];
  });
}

/** A layer passing this close to the camera (share of the lens) while it covers this much of the frame sweeps the lens. */
const SWEEP_NEAR = 0.6,
  SWEEP_COVER = 0.5;
/**
 * Spans where a layer the camera is about to pass still shows and fills much of the frame: it sweeps across the lens
 * as one huge defocused blur and vanishes (a shot the camera flies through instead of leaving behind).
 */
export function lensSweeps(c: Compiled): { layer: string; from: number; to: number }[] {
  const out: { layer: string; from: number; to: number }[] = [];
  const W = c.meta.width,
    H = c.meta.height,
    len = duration(c),
    dt = 1 / 30;
  for (const g of c.groups) {
    if (!g.camera || g.parent !== null) continue;
    const open = new Map<string, number>();
    const close = (id: string, t: number) => {
      const from = open.get(id)!;
      if (t - from >= 2 * dt - 1e-9) out.push({ layer: id, from, to: t });
      open.delete(id);
    };
    for (let t = 0; t < len; t += dt) {
      const cam = camOf(cameraProps(g.camera, t, t, c));
      const now = new Set<string>();
      if (cam.lens)
        for (const l of g.layers) {
          if (l.fixed || l.allow?.lens || !layerLive(l, g, t)) continue;
          const p = layerProps(l, t - l.start, c);
          if (Number(p.opacity ?? 1) < 0.3 || p.points || !(Number(p.w) > 0)) continue;
          const q = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H);
          if (q.d <= NEAR * cam.lens || q.d > SWEEP_NEAR * cam.lens) continue;
          const k = q.s * (Number(p.scale) || 1),
            w = Number(p.w) * k,
            h = (Number(p.h) || 0) * k;
          const ix = Math.max(0, Math.min(W, q.sx + w / 2) - Math.max(0, q.sx - w / 2)),
            iy = Math.max(0, Math.min(H, q.sy + h / 2) - Math.max(0, q.sy - h / 2));
          if (ix * iy * nearFade(q.d, cam.lens) < W * H * SWEEP_COVER) continue;
          now.add(l.id);
          if (!open.has(l.id)) open.set(l.id, t);
        }
      for (const id of open.keys()) if (!now.has(id)) close(id, t);
    }
    for (const id of open.keys()) close(id, len);
  }
  return out;
}

/**
 * Spans where the element the camera follows (its focus names it, "@id") is visible and yet out of the frame, or past
 * the camera: a follow that lags or pushes in too far loses its subject. A deliberate rush at the lens is allowed
 * (allow.lens).
 */
export function subjectLost(c: Compiled): { layer: string; from: number; to: number }[] {
  const out: { layer: string; from: number; to: number }[] = [];
  const W = c.meta.width,
    H = c.meta.height,
    len = duration(c),
    dt = 1 / 30;
  for (const g of c.groups) {
    if (!g.camera || g.parent !== null) continue;
    for (const id of new Set(focusRefs(g.camera).map((r) => r.id))) {
      const l = g.layers.find((m) => m.id === id || m.name === id);
      if (!l || l.fixed || l.allow?.lens) continue;
      let from = -1;
      const close = (t: number) => {
        if (from >= 0 && t - from >= 2 * dt - 1e-9) out.push({ layer: l.id, from, to: t });
        from = -1;
      };
      for (let t = 0; t < len; t += dt) {
        let lost = false;
        if (layerLive(l, g, t)) {
          const p = layerProps(l, t - l.start, c);
          if (Number(p.opacity ?? 1) >= 0.5) {
            const cam = camOf(cameraProps(g.camera, t, t, c));
            const q = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H);
            lost = q.d <= NEAR * cam.lens || q.sx < 0 || q.sx > W || q.sy < 0 || q.sy > H;
          }
        }
        if (lost && from < 0) from = t;
        if (!lost) close(t);
      }
      close(len);
    }
  }
  return out;
}

/** The stage hides a layer once its opacity or scale is this small. */
export const hiddenByProps = (p: Record<string, any>): boolean => p.opacity <= 0.001 || p.scale <= 0.001;

// Cards: an element whose `card` names another element of its group turns and travels with it as one plane.
const RAD = Math.PI / 180;
const n = (v: unknown, d = 0): number => (v === undefined || v === null || v === '' ? d : Number(v) || 0);
function turnVector(dx: number, dy: number, dz: number, turn: number, ty: number, tx: number) {
  [dx, dy] = [dx * Math.cos(turn * RAD) - dy * Math.sin(turn * RAD), dx * Math.sin(turn * RAD) + dy * Math.cos(turn * RAD)];
  [dx, dz] = [dx * Math.cos(ty * RAD) + dz * Math.sin(ty * RAD), -dx * Math.sin(ty * RAD) + dz * Math.cos(ty * RAD)];
  [dy, dz] = [dy * Math.cos(-tx * RAD) - dz * Math.sin(-tx * RAD), dy * Math.sin(-tx * RAD) + dz * Math.cos(-tx * RAD)];
  return [dx, dy, dz] as const;
}
/**
 * An element's props on its card (l.card), at this frame: where its place on the card is now that the card has moved,
 * turned (rotate, tiltX, tiltY), scaled and faded from where it rests, and the card's z as cardZ (its depth order).
 * `now` gives an element's props at this frame. Answers p itself for an element on no card.
 */
export function onCard(l: CompiledLayer, p: Record<string, any>, layers: CompiledLayer[], now: (l: CompiledLayer) => Record<string, any>): Record<string, any> {
  const card = l.card ? layers.find((m) => m.id === l.card && m !== l && !m.card) : undefined;
  if (!card) return p;
  const q = now(card),
    r = card.props as Record<string, any>;
  const k = n(q.scale, 1) / (n(r.scale, 1) || 1),
    turn = n(q.rotate) - n(r.rotate),
    ty = n(q.tiltY) - n(r.tiltY),
    tx = n(q.tiltX) - n(r.tiltX);
  // its place on the card at rest, scaled, turned in the card's plane, then the card's tilts (as CSS does them)
  let [dx, dy, dz] = turnVector((n(p.x) - n(r.x)) * k, (n(p.y) - n(r.y)) * k, (n(p.z) - n(r.z)) * k, turn, ty, tx);
  if (q.anchorX != null || q.anchorY != null) {
    const scale = n(q.scale, 1);
    const ax = q.anchorX == null ? 0 : (n(q.w) / 2 - n(q.anchorX)) * scale;
    const ay = q.anchorY == null ? 0 : (n(q.h) / 2 - n(q.anchorY)) * scale;
    const [x, y, z] = turnVector(ax, ay, 0, n(q.rotate), n(q.tiltY), n(q.tiltX));
    dx += x;
    dy += y;
    dz += z;
  }
  return {
    ...p,
    x: n(q.x) + dx,
    y: n(q.y) + dy,
    z: n(q.z) + dz,
    rotate: n(p.rotate) + turn,
    tiltX: n(p.tiltX) + tx,
    tiltY: n(p.tiltY) + ty,
    scale: n(p.scale, 1) * k,
    opacity: n(p.opacity, 1) * Math.max(0, Math.min(1, n(q.opacity, 1))),
    cardZ: n(q.z),
  };
}

/** How far the eye is from a flat composition's elements when they tilt: as a 50 mm lens sees a 1080 px frame. */
export const FLAT_EYE = 2000;
