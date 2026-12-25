// How the preview is drawn, picked in the preview's header (preview-quality-menu.tsx) and kept on this device. Exports
// are always full.
// - Motion blur (runtime/depth.ts): full, as an export draws it; fast, no streak on a layer that fills much of the
//   frame (WebKit draws that filter on the CPU: about 5 times a frame's cost in the sample's heaviest stretch); off.
//   Fast unless picked otherwise on a Mac and in WebKit on the web (Safari, an iPad), where the stage shares the UI's
//   thread, so they play lighter; elsewhere full.
// - Resolution: the share of the composition's own pixels the preview is drawn at and kept at, scaled up to the view
//   (docs/decisions/frame-supply.md#quality). A view that shows fewer pixels than that already draws no more. Full draws
//   every pixel of the view. Export stays full.
import { tsxFormat } from './tsx-open';
import { platform, signal, Storage } from 'nsh';
import { PREVIEW_SCALES } from '../../core/bake-scale.ts';
import { scoped, scopedComputed } from '../scope';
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
/** The composition's frame as the preview shows it, in device pixels, once the frame has been measured. */
export const fittedSize = scopedComputed(() => {
  const fit = shownFit()();
  const film = timeline() ?? tsxFormat();
  if (!fit || !film?.width || !film.height) return null;
  return { width: Math.round(film.width * fit.share), height: Math.round(film.height * fit.share) };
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

// The engine's preview drawn natively in a GPU view on the Studio's own device (features/native-stage.tsx, #1499), with
// no web view: on every desktop (macOS, Windows, Linux).
export const supportsNativePreview = platform.os === 'macos' || platform.os === 'windows' || platform.os === 'linux';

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
