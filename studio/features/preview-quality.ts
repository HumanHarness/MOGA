// How the preview is drawn, picked in the preview's header (preview-quality-menu.tsx) and kept on this device. Exports
// are always full.
// - Motion blur (runtime/depth.ts): full, as an export draws it; fast, no streak on a layer that fills much of the
//   frame (WebKit draws that filter on the CPU: about 5 times a frame's cost in the sample's heaviest stretch); off.
// - Resolution: full, or half, at which the seconds the preview plays baked (studio/features/bake-preview.ts) are made
//   at half the composition's size and drawn up to the stage's (a quarter of the pixels to paint and encode). Paused,
//   the stage always paints at the size it is shown.
// - Whether the seconds ahead of the playhead bake while it plays (bake-preview.ts; off by default, `true` in
//   `moga.bake-while-playing` turns it on, with no control yet). On a MacBook Air M3 it froze the preview while
//   playing in 4 of 6 runs, and one capture view bakes at a tenth of real time, too slow to keep ahead (PR #645).
// - How much disk the baked seconds may take (Settings): past it the least recently used go (ops/registry/bake.ts).
import { signal, Storage } from 'nsh';

export type MotionLevel = 'full' | 'fast' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'fast', 'off'];
export type Resolution = 'full' | 'half';
export const RESOLUTIONS: readonly Resolution[] = ['full', 'half'];

export const previewMotion = signal<MotionLevel>('full');
export const previewResolution = signal<Resolution>('full');
/** The size the preview's seconds are baked at. */
export const bakeScale = () => (previewResolution() === 'half' ? 0.5 : 1);

export const bakeWhilePlaying = signal(false);

export const BAKE_CACHES: readonly number[] = [1, 2, 5, 10, 20];
/** GiB of disk the baked seconds may hold. */
export const bakeCache = signal(2);
export function setBakeCache(g: number) {
  bakeCache.set(g);
  void Storage.setItem('moga.bake-cache', String(g));
}

export function setPreviewMotion(m: MotionLevel) {
  previewMotion.set(m);
  void Storage.setItem('moga.preview-motion', m);
}
export function setPreviewResolution(r: Resolution) {
  previewResolution.set(r);
  void Storage.setItem('moga.preview-resolution', r);
}

void Storage.getItem('moga.preview-motion').then((kept) => {
  if (kept && (MOTION_LEVELS as readonly string[]).includes(kept)) previewMotion.set(kept as MotionLevel);
});
void Storage.getItem('moga.preview-resolution').then((kept) => {
  if (kept && (RESOLUTIONS as readonly string[]).includes(kept)) previewResolution.set(kept as Resolution);
});
void Storage.getItem('moga.bake-cache').then((kept) => {
  if (kept && BAKE_CACHES.includes(Number(kept))) bakeCache.set(Number(kept));
});
void Storage.getItem('moga.bake-while-playing').then((kept) => {
  if (kept === 'true') bakeWhilePlaying.set(true);
});
