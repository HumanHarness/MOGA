// Painting an element in a depth space (core/depth.ts): where it lands, how big, what is in front, how soft.
import { project, lensBlur, nearFade, depthIndex, linePoints, linePieces, type Cam } from '../core/depth.ts';
import { clamp } from '../core/core.ts';
import type { CompiledLayer } from '../core/types.ts';

/**
 * Places an element already painted flat (paintLayer: its own move, rotation, scale, opacity, blur) into the camera's
 * depth space: its centre where its z projects to, scaled by its distance, nearer over farther, blurred by the lens.
 * Answers the scale it is drawn at, or 0 when it has passed the camera (then it is hidden); 1 for an element on the frame.
 */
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
  e.style.transform = `translate(${q.sx}px,${q.sy}px) translate(-50%,-50%) ${tilt(p, cam.lens * cam.zoom)}rotate(${(p.rotate || 0) - (cam.roll || 0)}deg) scale(${(p.scale ?? 1) * q.s})`;
  // an element on a card is drawn in its card's depth, so the card's parts keep their order however it turns
  e.style.zIndex = depthIndex(p.cardZ === undefined ? q.d : cam.lens + cam.z - Number(p.cardZ));
  if (seen < 1) e.style.opacity = String(clamp(Number(p.opacity ?? 1)) * seen);
  // a CSS filter is drawn before the transform scales it: divide by the scale to get screen px
  const blur = (Number(p.blur) || 0) + lensBlur(q.d, cam);
  e.dataset.blur = blur.toFixed(1);
  const k = Math.max(1e-3, (p.scale ?? 1) * q.s);
  e.style.filter = blur > 0.05 ? `blur(${(blur / k).toFixed(2)}px)` : '';
  return q.s;
}

const SVG = 'http://www.w3.org/2000/svg';
/**
 * A line in depth (a shape with points): each piece of it a frame-sized SVG of its own, projected, as thick as its
 * distance draws it, blurred and faded by it, at its own z-index. The element itself is left without a transform,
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
      svg.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:visible;pointer-events:none`;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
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
    path.setAttribute('d', 'M' + qs.map((q) => `${q.sx.toFixed(1)} ${q.sy.toFixed(1)}`).join(' L'));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', p.stroke || 'currentColor');
    path.setAttribute('stroke-width', String((Number(p.strokeWidth ?? 8) || 0) * k * s));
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

/** How far a layer streaks while the shutter is open, as Gaussian standard deviations along x and y on screen (a box of
 * length L has one of about 0.3 L): its own move, or, through a camera with a shutter (prev: the camera when it opened),
 * the way its projection crossed the frame, so a fast pan smears the whole space and the thing it follows stays sharp. */
export function streak(l: CompiledLayer, p: Record<string, any>, q: Record<string, any>, cam: Cam, prev: Cam | null, W: number, H: number): [number, number] {
  if (!prev) {
    const k = (l.fixed ? 1 : cam.zoom) * 0.3;
    return [Math.abs((Number(p.x) || 0) - (Number(q.x) || 0)) * k, Math.abs((Number(p.y) || 0) - (Number(q.y) || 0)) * k];
  }
  const a = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H),
    b = project(Number(q.x) || 0, Number(q.y) || 0, Number(q.z) || 0, prev, W, H);
  if (a.d <= 0 || b.d <= 0) return [0, 0];
  return [Math.min(MAX_STREAK, Math.abs(a.sx - b.sx) * 0.3), Math.min(MAX_STREAK, Math.abs(a.sy - b.sy) * 0.3)];
}
const MAX_STREAK = 90;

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
  let dx = (n(p.x) - n(r.x)) * k,
    dy = (n(p.y) - n(r.y)) * k,
    dz = (n(p.z) - n(r.z)) * k;
  [dx, dy] = [dx * Math.cos(turn * RAD) - dy * Math.sin(turn * RAD), dx * Math.sin(turn * RAD) + dy * Math.cos(turn * RAD)];
  [dx, dz] = [dx * Math.cos(ty * RAD) + dz * Math.sin(ty * RAD), -dx * Math.sin(ty * RAD) + dz * Math.cos(ty * RAD)];
  [dy, dz] = [dy * Math.cos(-tx * RAD) - dz * Math.sin(-tx * RAD), dy * Math.sin(-tx * RAD) + dz * Math.cos(-tx * RAD)];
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
