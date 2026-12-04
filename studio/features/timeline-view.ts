// The timeline's frame of view: row sizes shared by the header column and the lanes, the ruler's ticks and labels, and
// the window of time every lane draws (zoom and the time at its left edge), with the wheel, pinch and framing that move
// it. Split from timeline.tsx.
import { type PinchEvent, type WheelEvent } from 'nsh';
import { playhead, duration, type Selection } from '../store';
import { layerSpan } from './layer-focus';
import { scoped, scopedComputed, scopeEffect } from '../scope';

// row heights, shared by the header column and the lanes so they stay in line
export const ROW = { ruler: 'h-12', lane: 'h-7', track: 'h-10' } as const;
/** The ruler (chapters over the ticks) and the gap under it, in pixels. */
export const RULER = 48 + 4;
// the playhead's head is h-2.5 w-2.5 (10 px), centred on the time it marks
export const HEAD = 10;
// the track headers' column: name, eye, solo and 层级; HEAD_W is its width in points, for what is placed by hand
export const HEADER = 'w-48';
export const HEAD_W = 192;

export const same = (a: Partial<Selection> | null, b: Partial<Selection>) =>
  !!a && a.scope === b.scope && a.scene === b.scene && a.track === b.track && a.layer === b.layer;

// ---- the ruler: major ticks about 100 px apart on a 1/2/5 ladder, five minor ticks to each
export const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60];
export function ticks(duration: number, pps: number) {
  const major = STEPS.find((s) => s * pps >= 100) ?? 60;
  const minor = major / 5;
  const out: { x: number; t: number; major: boolean }[] = [];
  for (let i = 0; i * minor <= duration + 1e-6; i++) out.push({ x: i * minor * pps, t: i * minor, major: i % 5 === 0 });
  return { major, out };
}
export const label = (t: number, major: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${(major < 1 ? s.toFixed(1) : Math.round(s).toString()).padStart(major < 1 ? 4 : 2, '0')}`;
};

export const LANE = 28 + 4; // h-7 and the gap under it
// ---- the lanes: every lane draws the same window of time (zoom and the time at its left edge), so they stay in line
export const zoom = scoped(1);
export const width = scoped(0);
export const left = scoped(0);
/** The stretch the timeline covers: the whole video, or on a layer's tab that element's own start to end. */
export const view = scopedComputed(() => layerSpan() ?? { from: 0, to: duration() || 1 });
const span = () => Math.max(view().to - view().from, 1 / 30);
/** Keeps the left edge where the window it shows stays inside the stretch. */
const clampLeft = (t: number, z = zoom()) => Math.max(view().from, Math.min(view().to - span() / z, t));
export const pps = scopedComputed(() => (Math.max(width() - 16, 100) / span()) * zoom());
export const extent = scopedComputed(() => view().to * pps() + 16);
// a layer's tab opens on its element's whole stretch; leaving it, the video is shown whole again
let wasSpan = false;
scopeEffect(() => {
  const s = layerSpan();
  if (s) {
    zoom.set(1);
    left.set(s.from);
  } else if (wasSpan) frameAll();
  wasSpan = !!s;
});
/** Zooms, keeping the playhead where it is on screen when it can. */
export function zoomTo(z: number) {
  const next = Math.max(1, Math.min(24, z));
  zoom.set(next);
  left.set(clampLeft(playhead() - span() / next / 2, next));
}
/** A wheel over the ruler and the lanes: up and down zoom about the playhead (a touchpad's two fingers too), sideways
 * (or with Shift) moves along the film. */
export function wheel(e: WheelEvent) {
  const k = e.deltaMode === 'lines' ? 16 : 1;
  const dx = e.modifiers.shift ? e.delta.y : e.delta.x;
  if (Math.abs(dx) > Math.abs(e.delta.y) || e.modifiers.shift) {
    left.set(clampLeft(left() + (dx * k) / pps()));
    return;
  }
  zoomTo(zoom() * Math.exp((-e.delta.y * k) / 200));
}
/** Over the tracks the wheel scrolls them up and down (natively); a sideways swipe or Shift pans the time, as over the ruler. */
export function sideways(e: WheelEvent) {
  const dx = e.modifiers.shift ? e.delta.y : e.delta.x;
  if (Math.abs(dx) > Math.abs(e.delta.y) || e.modifiers.shift) wheel(e);
}
/** A touchpad pinch anywhere on the timeline zooms about the playhead. */
export const pinch = (e: PinchEvent) => zoomTo(zoom() * (1 + e.delta));
/** Level of detail: the timeline frames one stretch (a component's, a scene's), or the whole video again. */
export function frameStretch(from: number, to: number) {
  if (to <= from) return;
  const w = Math.min(span(), (to - from) * 1.2);
  const z = Math.max(1, span() / w);
  zoom.set(z);
  left.set(clampLeft(from - (w - (to - from)) / 2, z));
}
export function frameAll() {
  zoom.set(1);
  left.set(view().from);
}
/** The time at the lanes' left edge, and moving it there (as a sideways swipe does), kept inside the video. */
export const timeLeft = () => left();
export function panTo(t: number) {
  left.set(clampLeft(t));
}
