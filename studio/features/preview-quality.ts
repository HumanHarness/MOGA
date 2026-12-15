// How the preview is drawn, picked in the preview's header (preview-quality-menu.tsx) and kept on this device. Exports
// are always full.
// - Motion blur (runtime/depth.ts): full, as an export draws it; fast, no streak on a layer that fills much of the
//   frame (WebKit draws that filter on the CPU: about 5 times a frame's cost in the sample's heaviest stretch); off.
//   Fast unless picked otherwise on a Mac, where the preview's seconds bake as it is drawn (moga-capture), so they
//   play and bake lighter, and in WebKit on the web (Safari, an iPad), where the stage shares the UI's thread; elsewhere full.
// - Resolution: the seconds the preview plays baked (studio/features/bake-preview.ts) are made at the largest size this
//   window could show the composition at, fitted whole in its device pixels and rounded up to one of core/bake-scale.ts's
//   sizes, measured once when a composition of that size opens in the tab: a 4K film in a 1920 × 1080 window at 2x
//   bakes whole, at 1x it bakes at 0.5; a 1080p film in a 1440 × 900 window at 1x bakes at 0.75. Resizing the preview,
//   its panels or the window later bakes nothing again (every size would be a new key for every frame); a preview
//   shown more than 1.15 times the composition's size (a 1080p film on a 4K screen at 2x) bakes at that size instead,
//   up to twice it, and keeps it once it has, so its baked frames look as sharp as the live page. Lower resolutions reduce the bake further and also reduce the
//   pixels a live code layer is asked to draw, independently of its on-screen size. Export stays full.
// - Whether the seconds ahead of the playhead bake while it plays (bake-preview.ts; on by default on a Mac, `false` in
//   `moga.bake-while-playing` turns it off, with no control yet), so each time through plays smoother: on an M3 with
//   fast blur, MOGA 宣传片 from 0:40 played 32 %, 82 % and 98 % of its frames baked in passes 1 to 3, the slowest
//   second 35, 54 and 60 fps (46 with it off); with full blur it bakes too slowly to catch up (#679).
// - How much disk the baked seconds may take (Settings): past it the least recently used go (ops/registry/bake.ts).
import { pixelRatio, platform, signal, Storage, untracked, windowSize } from 'nsh';
import { bakeScaleFor, bakeSize, ENLARGE_FROM, PREVIEW_SCALES } from '../../core/bake-scale.ts';
import { perScope, scoped, scopedComputed } from '../scope';
import { timeline } from '../store';

export type MotionLevel = 'full' | 'fast' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'fast', 'off'];
export type Resolution = keyof typeof PREVIEW_SCALES;
export const RESOLUTIONS = Object.keys(PREVIEW_SCALES) as Resolution[];
export const previewScale = () => PREVIEW_SCALES[previewResolution()];

/** The web version in WebKit (Safari, and every browser on an iPad or iPhone): the preview's stage shares the page's
 * thread there (no out-of-process frames), so what its blur costs, live or baking, the UI pays. */
export const sharedThread =
  platform.os === 'web' &&
  typeof navigator !== 'undefined' &&
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent);
export const previewMotion = signal<MotionLevel>(platform.os === 'macos' || sharedThread ? 'fast' : 'full');
export const previewResolution = signal<Resolution>('full');
/** The fitted frame in device pixels relative to the composition, and the pixel ratio used to measure it. */
export type PreviewFit = { share: number; dpr: number };
export const shownFit = scoped<() => PreviewFit | null>(() => null);
// Per tab, the window share each composition size was first measured at.
const windowShares = perScope(() => new Map<string, number>());
/** The share of the composition's pixels this window could show it at, fitted whole (at most 1), as measured when a
 * composition of this size first opened in the tab; the window's size and pixel ratio are read, not followed. */
export const windowShare = scopedComputed(() => {
  const film = timeline();
  if (!film?.width || !film.height) return 1;
  const key = `${film.width}x${film.height}`;
  const kept = windowShares().get(key);
  if (kept !== undefined) return kept;
  const { width, height } = untracked(windowSize);
  if (!(width > 0 && height > 0)) return 1;
  const dpr = untracked(pixelRatio);
  const share = Math.min(1, (width * dpr) / film.width, (height * dpr) / film.height);
  windowShares().set(key, share);
  return share;
});
// In this window, the largest share past ENLARGE_FROM each composition size was shown at, in any tab: kept, so shrinking
// back or another tab's smaller preview bakes nothing again.
const enlarged = new Map<string, number>();
/** The share the preview shows the composition at once that is more than ENLARGE_FROM times its size (a 1080p film on
 * a 4K screen at 2x): its seconds then bake at that size, not enlarged from the composition's (at most 2). */
export const enlargedShare = scopedComputed(() => {
  const film = timeline();
  if (!film?.width || !film.height) return 0;
  const key = `${film.width}x${film.height}`;
  const seen = enlarged.get(key) ?? 0;
  const share = Math.min(2, shownFit()()?.share ?? 0);
  if (share <= ENLARGE_FROM || share <= seen) return seen;
  enlarged.set(key, share);
  return share;
});
/** The size the preview's seconds are baked at. */
export const bakeScale = scopedComputed(() => bakeScaleFor(Math.max(windowShare(), enlargedShare()), previewScale()));
/** The numbers behind the quality chip, once the frame has been measured. */
export const bakeDetails = scopedComputed(() => {
  const fit = shownFit()();
  const film = timeline();
  if (!fit || !film?.width || !film.height) return null;
  const scale = bakeScale();
  return {
    ...fit,
    fittedWidth: Math.round(film.width * fit.share),
    fittedHeight: Math.round(film.height * fit.share),
    scale,
    ...bakeSize(film.width, film.height, scale),
  };
});

// One preference for all project windows on this device, on by default where it is supported (decided 2026-12-11 on
// bench/preview-frames/scenarios-mac-mini-window-*.json: at the window's bake size every scenario played as much from
// the cache as with it off, and scrubs and edits showed baked frames several times sooner). An explicit click wins over
// a late startup read.
export const supportsFramePreview = platform.os === 'macos';
export const framePreview = signal(supportsFramePreview);
const FRAME_PREVIEW = 'moga.frame-preview';
let choseFramePreview = false;
export function setFramePreview(on: boolean) {
  choseFramePreview = true;
  framePreview.set(on);
  void Storage.setItem(FRAME_PREVIEW, String(on));
}
if (supportsFramePreview)
  void Storage.getItem(FRAME_PREVIEW).then((value) => {
    if (!choseFramePreview) framePreview.set(value !== 'false');
  });

// The preview drawn by MOGA's own engine (runtime/engine-stage.html; docs/decisions/gpu-engine.md, "The Studio's preview
// through the engine"): a beta, off unless turned on in Settings, kept on this device for all its project windows.
export const enginePreview = signal(false);
const ENGINE_PREVIEW = 'moga.engine-preview';
let choseEnginePreview = false;
export function setEnginePreview(on: boolean) {
  choseEnginePreview = true;
  enginePreview.set(on);
  void Storage.setItem(ENGINE_PREVIEW, String(on));
}
void Storage.getItem(ENGINE_PREVIEW).then((value) => {
  if (!choseEnginePreview) enginePreview.set(value === 'true');
});

// The engine's preview drawn natively in a GPU view on the Studio's own device (features/native-stage.tsx, #1499), in
// place of its page in a web view: on every desktop (macOS, Windows, Linux), on unless turned off in Settings while the
// two are compared.
export const supportsNativePreview = platform.os === 'macos' || platform.os === 'windows' || platform.os === 'linux';
export const nativePreview = signal(supportsNativePreview);
const NATIVE_PREVIEW = 'moga.native-preview';
let choseNativePreview = false;
export function setNativePreview(on: boolean) {
  choseNativePreview = true;
  nativePreview.set(on);
  void Storage.setItem(NATIVE_PREVIEW, String(on));
}
if (supportsNativePreview)
  void Storage.getItem(NATIVE_PREVIEW).then((value) => {
    if (!choseNativePreview) nativePreview.set(value !== 'false');
  });

export const bakeWhilePlaying = signal(platform.os === 'macos');

export const BAKE_CACHES: readonly number[] = [1, 2, 5, 10, 16, 20, 32, 64];
/** GiB of disk the baked seconds may hold: 16 on a computer, where frame preview keeps lossless frames (a 1080p second
 * of grainy footage takes about 100 MiB of them), 2 on a phone or tablet. The web version keeps at most 1 GiB of engine-baked
 * frames, whatever this says (ops/disk-budget.ts TAB_BUDGET, ops/engine-baked.ts). */
export const bakeCache = signal(platform.os === 'macos' || platform.os === 'windows' || platform.os === 'linux' ? 16 : 2);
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
