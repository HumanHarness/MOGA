// Painting an element in a depth space (core/depth.ts): where it lands, how big, what is in front, how soft.
import { project, lensBlur, nearFade, depthIndex, linePoints, linePieces, type Cam } from '../core/depth.ts';
import { clamp } from '../core/core.ts';
import type { CompiledLayer } from '../core/types.ts';
import { anchorOffset } from './props.ts';

/**
 * Places an element already painted flat (paintLayer: its own move, rotation, scale, opacity, blur) into the camera's
 * depth space: its centre where its z projects to, scaled by its distance, nearer over farther, blurred by the lens.
 * Answers the scale it is drawn at, or 0 when it has passed the camera (then it is hidden); 1 for an element on the frame.
 */
/** The stacking order of an element in front (props.front): over every depth, under the frame's fixed ones. */
const FRONT = 10_000_000;
export function placeInDepth(e: HTMLElement, l: CompiledLayer, p: Record<string, any>, cam: Cam, W: number, H: number): number {
  // an element on the frame (fixed) is drawn over the whole space, ordered among the others on the frame by its z
  if (l.fixed) {
    e.style.zIndex = String(10_000_001 + Math.max(0, Math.round((Number(p.z) || 0) * 100)));
    return 1;
  }
  const line = l.type === 'shape' ? linePoints(p.points) : null;
  if (line) return paintLine(e, p, line, cam, W, H);
  const q = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H);
  const seen = nearFade(q.d, cam.lens);
  e.dataset.depth = q.d.toFixed(1);
  if (seen <= 0) {
    if (l.type === 'code') e.style.visibility = 'hidden';
    else e.style.display = 'none';
    return 0;
  }
  e.style.transform = `translate(${q.sx}px,${q.sy}px) translate(-50%,-50%) ${tilt(p, cam.lens * cam.zoom)}rotate(${(p.rotate || 0) - (cam.roll || 0)}deg) scale(${(p.scale ?? 1) * q.s})${anchorOffset(p)}`;
  // an element on a card is drawn in its card's depth, so the card's parts keep their order however it turns
  e.style.zIndex = depthIndex(p.cardZ === undefined ? q.d : cam.lens + cam.z - Number(p.cardZ));
  // front: drawn over everything else in the space wherever its depth puts it (a carrier that must never go behind a
  // card it flies past), still under what is fixed on the frame
  if (Number(p.front) > 0) e.style.zIndex = String(FRONT);
  if (seen < 1) e.style.opacity = String(clamp(Number(p.opacity ?? 1)) * seen);
  // a CSS filter is drawn before the transform scales it: divide by the scale to get screen px
  const blur = (Number(p.blur) || 0) + lensBlur(q.d, cam);
  e.dataset.blur = blur.toFixed(1);
  const k = Math.max(1e-3, (p.scale ?? 1) * q.s);
  e.style.filter = blur > 0.05 ? `blur(${(blur / k).toFixed(2)}px)` : '';
  return q.s;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Above this box area (px²) a layer's streak is one stretched Gaussian, not many copies. */
const BIG = 640 * 360;
/**
 * A line in depth (a shape with points): each piece of it an SVG of its own, projected, as thick as its distance draws
 * it, blurred and faded by it, at its own z-index. Each SVG is only as big as its piece and its stroke: a piece is a
 * layer of its own, and frame-sized ones made the sample's 3 s trail weigh 1.3 GB on WebKit. The element itself is left without a transform,
 * opacity or z-index, so it makes no layer of its own and its pieces stand between the other elements of the space.
 * Answers the scale its nearest piece is drawn at, or 0 when none shows.
 */
function paintLine(e: HTMLElement, p: Record<string, any>, line: number[][], cam: Cam, W: number, H: number): number {
  Object.assign(e.style, { transform: '', zIndex: '', opacity: '', filter: '', willChange: 'auto', background: '', border: '', width: '0', height: '0' });
  const k = Number(p.scale ?? 1),
    o = [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0];
  const pieces = linePieces(
    line.map((q) => q.map((v, j) => o[j]! + v * k)),
    p.draw === undefined ? 1 : Number(p.draw),
    Number(p.drawStart) || 0,
  );
  // the pieces are in a plain box of their own, so the shape's own paint (an SVG first child is its path) leaves them be
  let box = e.firstElementChild as HTMLElement | null;
  if (!box?.classList.contains('line')) {
    box = document.createElement('div');
    box.className = 'line';
    box.style.cssText = 'position:absolute;left:0;top:0';
    e.replaceChildren(box);
  }
  if (box.childElementCount !== pieces.length) {
    box.replaceChildren();
    for (let i = 0; i < pieces.length; i++) {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('class', 'piece');
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
      svg.appendChild(document.createElementNS(SVG, 'path'));
      box.appendChild(svg);
    }
  }
  let near = 0;
  pieces.forEach((piece, i) => {
    const svg = box.children[i] as SVGSVGElement,
      path = svg.firstElementChild as SVGPathElement;
    const qs = piece?.map((q) => project(q[0]!, q[1]!, q[2]!, cam, W, H)) ?? [];
    const d = qs.reduce((a, q) => a + q.d, 0) / (qs.length || 1);
    const seen = Math.min(...qs.map((q) => nearFade(q.d, cam.lens)));
    if (!qs.length || seen <= 0) {
      svg.style.display = 'none';
      return;
    }
    const s = (cam.lens / d) * cam.zoom;
    near = Math.max(near, s);
    svg.style.display = '';
    svg.style.zIndex = depthIndex(d);
    svg.style.opacity = String(clamp(Number(p.opacity ?? 1)) * seen);
    const blur = (Number(p.blur) || 0) + lensBlur(d, cam);
    svg.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '';
    const sw = (Number(p.strokeWidth ?? 8) || 0) * k * s;
    // the piece's box: its points, with half its stroke (a miter at most twice that) on every side, whole pixels
    const pad = Math.ceil(sw) + 1;
    const x0 = Math.floor(Math.min(...qs.map((q) => q.sx))) - pad,
      y0 = Math.floor(Math.min(...qs.map((q) => q.sy))) - pad;
    const w = Math.ceil(Math.max(...qs.map((q) => q.sx))) + pad - x0,
      h = Math.ceil(Math.max(...qs.map((q) => q.sy))) + pad - y0;
    // a piece wholly off the frame, its blur included (three times its radius), is not drawn at all
    const reach = 3 * blur;
    if (x0 + w < -reach || y0 + h < -reach || x0 > W + reach || y0 > H + reach) {
      svg.style.display = 'none';
      return;
    }
    Object.assign(svg.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
    svg.setAttribute('viewBox', `${x0} ${y0} ${w} ${h}`);
    path.setAttribute('d', 'M' + qs.map((q) => `${q.sx.toFixed(1)} ${q.sy.toFixed(1)}`).join(' L'));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', p.stroke || 'currentColor');
    path.setAttribute('stroke-width', String(sw));
  });
  e.dataset.depth = near ? ((cam.lens * cam.zoom) / near).toFixed(1) : '';
  return near;
}

/** The z-index a flat group inside a depth space is drawn at: the depth of life size (z 0), plus its transition's order. */
export const flatGroupIndex = (cam: Cam, order: string): string => String(Number(depthIndex(cam.lens + cam.z)) + (Number(order) || 0));

// Tilt: an element turned about its own horizontal (tiltX) or vertical (tiltY) axis, drawn in perspective, as a card flips.
/** The CSS that tilts an element, seen from eye px away (the camera's lens in a depth space), or "" when it is not tilted. */
/** A camera without a lens moves the whole world: world point (x, y) to the frame centre, zoomed and turned by its roll. */
export function flatCamera(cam: Cam, W: number, H: number): string {
  return `translate(${W / 2}px,${H / 2}px) scale(${cam.zoom}) rotate(${-(cam.roll || 0)}deg) translate(${-cam.x}px,${-cam.y}px)`;
}

/** How far a layer moved on screen while the shutter was open, as a signed [dx, dy] in px: its own move, or, through a
 * camera with a shutter (prev: the camera when it opened), the way its projection crossed the frame, so a fast pan
 * smears the whole space and the thing it follows stays sharp. */
export function streak(l: CompiledLayer, p: Record<string, any>, q: Record<string, any>, cam: Cam, prev: Cam | null, W: number, H: number): [number, number] {
  let dx: number, dy: number;
  if (!prev) {
    const k = l.fixed ? 1 : cam.zoom;
    [dx, dy] = [((Number(p.x) || 0) - (Number(q.x) || 0)) * k, ((Number(p.y) || 0) - (Number(q.y) || 0)) * k];
  } else {
    const a = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H),
      b = project(Number(q.x) || 0, Number(q.y) || 0, Number(q.z) || 0, prev, W, H);
    if (a.d <= 0 || b.d <= 0) return [0, 0];
    [dx, dy] = [a.sx - b.sx, a.sy - b.sy];
  }
  const len = Math.hypot(dx, dy),
    k = len > MAX_STREAK ? MAX_STREAK / len : 1;
  return [dx * k, dy * k];
}
const MAX_STREAK = 300;

/**
 * Fill an SVG filter with a streak of [dx, dy] px, as a shutter sees a moving thing: the layer drawn at several points
 * along the way it moved and averaged (After Effects' samples per frame), each copy softened by a blur of the step
 * between them. It smears only along the motion, whatever its angle; a Gaussian stretched along x and y smears a
 * diagonal move every way at once. More samples the longer the streak (one every few px), and the filter covers only
 * the layer's box (w × h, 0 when unknown) and the streak's reach, so a long streak on many layers stays cheap.
 */
/**
 * How the preview draws motion blur, set in the Studio's settings (studio/features/preview-quality.ts): full, as a render
 * draws it; fast, no streak on a big layer (a whole shot, a panel), whose filter WebKit draws on the CPU (about 5 times
 * the cost of a frame of the sample's heaviest stretch on an M3); off, none. A render is always full; a baked second
 * is baked as the preview draws it (ops/registry/bake.ts). Set by the stage's load, or ?motion= on a page that bakes.
 */
export type MotionLevel = 'full' | 'fast' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'fast', 'off'];
let motion: MotionLevel = 'full';
export const motionLevel = () => motion;
export function setMotionLevel(m: unknown) {
  motion = MOTION_LEVELS.includes(m as MotionLevel) ? (m as MotionLevel) : 'full';
}
setMotionLevel(new URLSearchParams(globalThis.location?.search).get('motion'));

/** Sets the streak on f; false where the preview draws none (fast, a big layer): the layer is left as it is. */
export function streakFilter(f: SVGFilterElement, dx: number, dy: number, w: number, h: number): boolean {
  if (motion === 'fast' && w * h > BIG) return false;
  // a big layer (a whole shot, a panel) is too costly to draw many times over: it gets one copy, a Gaussian stretched
  // along x and y, which is close enough on something that fills much of the frame
  const taps = w * h > BIG ? 1 : Math.max(5, Math.min(24, Math.round(Math.hypot(dx, dy) / 4) + 2));
  if (f.childElementCount !== taps * 2 + 1) {
    f.replaceChildren();
    f.setAttribute('color-interpolation-filters', 'sRGB'); // average the colours as they are drawn, or a streak shifts hue
    for (let i = 0; i < taps; i++) {
      const o = document.createElementNS(SVG, 'feOffset');
      o.setAttribute('in', 'SourceGraphic');
      o.setAttribute('result', `t${i}`);
      const c = document.createElementNS(SVG, 'feComposite');
      c.setAttribute('operator', 'arithmetic');
      c.setAttribute('in', `t${i}`);
      c.setAttribute('in2', i ? `a${i - 1}` : `t${i}`);
      c.setAttribute('k2', String(1 / taps));
      c.setAttribute('k3', i ? '1' : '0');
      c.setAttribute('result', `a${i}`);
      f.append(o, c);
    }
    f.append(document.createElementNS(SVG, 'feGaussianBlur'));
  }
  const kids = f.children;
  for (let i = 0; i < taps; i++) {
    const u = taps > 1 ? i / (taps - 1) - 0.5 : 0;
    kids[i * 2]!.setAttribute('dx', (dx * u).toFixed(2));
    kids[i * 2]!.setAttribute('dy', (dy * u).toFixed(2));
  }
  // (copies a few px apart, softened by about half a step: a smooth streak with no halo across the motion)
  const sx = taps > 1 ? (Math.abs(dx) / (taps - 1)) * 0.5 : Math.abs(dx) * 0.3,
    sy = taps > 1 ? (Math.abs(dy) / (taps - 1)) * 0.5 : Math.abs(dy) * 0.3;
  kids[taps * 2]!.setAttribute('stdDeviation', `${sx.toFixed(2)} ${sy.toFixed(2)}`);
  // the region: the box and the reach of the streak each way (a fraction of the box; generous when the box is unknown)
  const reach = (d: number, s_: number, box: number) => (box > 0 ? Math.min(40, (Math.abs(d) / 2 + 3 * s_ + 4) / box) : 4);
  const rx = reach(dx, sx, w),
    ry = reach(dy, sy, h);
  f.setAttribute('x', `${(-rx * 100).toFixed(1)}%`);
  f.setAttribute('y', `${(-ry * 100).toFixed(1)}%`);
  f.setAttribute('width', `${((1 + 2 * rx) * 100).toFixed(1)}%`);
  f.setAttribute('height', `${((1 + 2 * ry) * 100).toFixed(1)}%`);
  return true;
}

export function tilt(p: Record<string, any>, eye: number): string {
  const x = Number(p.tiltX) || 0,
    y = Number(p.tiltY) || 0;
  if (!x && !y) return '';
  return `perspective(${Math.max(1, eye).toFixed(1)}px) ${x ? `rotateX(${-x}deg) ` : ''}${y ? `rotateY(${y}deg) ` : ''}`;
}
/** How far the eye is from a flat composition's elements when they tilt: as a 50 mm lens sees a 1080 px frame. */
export const FLAT_EYE = 2000;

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
