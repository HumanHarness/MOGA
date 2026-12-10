// How the preview is drawn, picked in the preview's header (preview-quality-menu.tsx) and kept on this device. Exports
// are always full.
// - Motion blur (runtime/depth.ts): full, as an export draws it; fast, no streak on a layer that fills much of the
//   frame (WebKit draws that filter on the CPU: about 5 times a frame's cost in the sample's heaviest stretch); off.
//   Fast unless picked otherwise on a Mac, where the preview's seconds bake as it is drawn (moga-capture), so they
//   play and bake lighter, and in WebKit on the web (Safari, an iPad), where the stage shares the UI's thread; elsewhere full, the only blur the render's pages bake (ops/registry/bake.ts).
// - Resolution: the seconds the preview plays baked (studio/features/bake-preview.ts) are made at the size the frame is
//   shown at, fitted whole on this screen (its device pixels, rounded up to one of core/bake-scale.ts's sizes): an iPad
//   shows a 1080p film at about 0.7 of it, so it bakes at 0.75. Half halves that again (a quarter of the pixels to paint
//   and encode). Each is drawn up to the stage's size. Paused, the stage always paints at the size it is shown.
// - Whether the seconds ahead of the playhead bake while it plays (bake-preview.ts; on by default on a Mac, `false` in
//   `moga.bake-while-playing` turns it off, with no control yet), so each time through plays smoother: on an M3 with
//   fast blur, MOGA 宣传片 from 0:40 played 32 %, 82 % and 98 % of its frames baked in passes 1 to 3, the slowest
//   second 35, 54 and 60 fps (46 with it off); with full blur it bakes too slowly to catch up (#679).
// - How much disk the baked seconds may take (Settings): past it the least recently used go (ops/registry/bake.ts).
// - Engine (an experiment): the page paints the stage's elements, as always, or the native engine draws the frames
//   (runtime/native-engine.ts: the Rust painter in wasm, with WebGPU); nothing bakes then.
import { platform, signal, Storage } from 'nsh';
import { bakeScaleFor } from '../../core/bake-scale.ts';

export type MotionLevel = 'full' | 'fast' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'fast', 'off'];
export type Resolution = 'full' | 'half';
export const RESOLUTIONS: readonly Resolution[] = ['full', 'half'];

/** The web version in WebKit (Safari, and every browser on an iPad or iPhone): the preview's stage shares the page's
 * thread there (no out-of-process frames), so what its blur costs, live or baking, the UI pays. */
export const sharedThread =
  platform.os === 'web' &&
  typeof navigator !== 'undefined' &&
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent);
export const previewMotion = signal<MotionLevel>(platform.os === 'macos' || sharedThread ? 'fast' : 'full');
export const previewResolution = signal<Resolution>('full');
/** The share of the composition's pixels the preview shows it at, fitted whole (preview-zoom.tsx sets it); null before
 * it is laid out. */
export const shownShare = signal<() => number | null>(() => null);
/** The size the preview's seconds are baked at. */
export const bakeScale = () => bakeScaleFor((shownShare()() ?? 1) * (previewResolution() === 'half' ? 0.5 : 1));

export const bakeWhilePlaying = signal(platform.os === 'macos');

export type Engine = 'page' | 'native';
export const ENGINES: readonly Engine[] = ['page', 'native'];
export const previewEngine = signal<Engine>('page');
export function setPreviewEngine(e: Engine) {
  previewEngine.set(e);
  void Storage.setItem('moga.preview-engine', e);
}
void Storage.getItem('moga.preview-engine').then((kept) => {
  if (kept && (ENGINES as readonly string[]).includes(kept)) previewEngine.set(kept as Engine);
});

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
  if (kept === 'true' || kept === 'false') bakeWhilePlaying.set(kept === 'true');
});
