// Painting an element in a depth space (core/depth.ts): where it lands, how big, what is in front, how soft.
import { project, lensBlur, nearFade, depthIndex, type Cam } from '../core/depth.ts';
import { clamp } from '../core/core.ts';
import type { CompiledLayer } from '../core/types.ts';

/**
 * Places an element already painted flat (paintLayer: its own move, rotation, scale, opacity, blur) into the camera's
 * depth space: its centre where its z projects to, scaled by its distance, nearer over farther, blurred by the lens.
 * Answers the scale it is drawn at, or 0 when it has passed the camera (then it is hidden).
 */
export function placeInDepth(e: HTMLElement, l: CompiledLayer, p: Record<string, any>, cam: Cam, W: number, H: number): number {
  const q = project(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0, cam, W, H);
  const seen = nearFade(q.d, cam.lens);
  e.dataset.depth = q.d.toFixed(1);
  if (seen <= 0) {
    if (l.type === 'code') e.style.visibility = 'hidden';
    else e.style.display = 'none';
    return 0;
  }
  e.style.transform = `translate(${q.sx}px,${q.sy}px) translate(-50%,-50%) ${tilt(p, cam.lens * cam.zoom)}rotate(${p.rotate || 0}deg) scale(${(p.scale ?? 1) * q.s})`;
  e.style.zIndex = depthIndex(q.d);
  if (seen < 1) e.style.opacity = String(clamp(Number(p.opacity ?? 1)) * seen);
  // a CSS filter is drawn before the transform scales it: divide by the scale to get screen px
  const blur = (Number(p.blur) || 0) + lensBlur(q.d, cam);
  e.dataset.blur = blur.toFixed(1);
  const k = Math.max(1e-3, (p.scale ?? 1) * q.s);
  e.style.filter = blur > 0.05 ? `blur(${(blur / k).toFixed(2)}px)` : '';
  return q.s;
}

/** The z-index a flat group inside a depth space is drawn at: the depth of life size (z 0), plus its transition's order. */
export const flatGroupIndex = (cam: Cam, order: string): string => String(Number(depthIndex(cam.lens + cam.z)) + (Number(order) || 0));

// Tilt: an element turned about its own horizontal (tiltX) or vertical (tiltY) axis, drawn in perspective, as a card flips.
/** The CSS that tilts an element, seen from eye px away (the camera's lens in a depth space), or "" when it is not tilted. */
export function tilt(p: Record<string, any>, eye: number): string {
  const x = Number(p.tiltX) || 0,
    y = Number(p.tiltY) || 0;
  if (!x && !y) return '';
  return `perspective(${Math.max(1, eye).toFixed(1)}px) ${x ? `rotateX(${-x}deg) ` : ''}${y ? `rotateY(${y}deg) ` : ''}`;
}
/** How far the eye is from a flat composition's elements when they tilt: as a 50 mm lens sees a 1080 px frame. */
export const FLAT_EYE = 2000;
