// Depth space: a composition whose camera has a lens draws its elements in perspective. Every element stays flat and
// faces the camera; its z (px, 0 = life size when the camera is at z 0, larger = nearer, as CSS and three.js count it)
// sets how big it is drawn,
// where it sits, what is in front of it and how far out of focus it is. A group marked `space: "shared"` puts its
// elements into the space it is in, so an element of the outer composition can pass between them.
import { keyedAt, layerProps, layersOf, clamp, resolve } from './core.ts';
import type { Compiled, CompiledGroup, CompiledLayer, CompiledSegment, Value } from './types.ts';

/** A camera at one moment. lens 0 is the flat camera (2D pan and zoom, z only orders and blurs). */
export type Cam = { x: number; y: number; zoom: number; focus: number; aperture: number; z: number; lens: number; roll?: number; shutter?: number };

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
