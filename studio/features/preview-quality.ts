// How the preview is drawn, picked in the preview's header (preview-quality-menu.tsx) and kept on this device. Exports
// are always full.
// - Motion blur: full, as an export draws it, or off. The engine blurs a large layer as cheaply as a small one, so there
//   is nothing between the two.
// - Resolution: the share of the composition's own pixels the preview is drawn at and kept at, scaled up to the view
//   (docs/decisions/frame-supply.md#quality). A view that shows fewer pixels than that already draws no more. Full draws
//   every pixel of the view. Export stays full.
import { tsxFormat } from './tsx-open';
import { platform, signal, Storage } from 'nsh';
import { PREVIEW_SCALES } from '../../core/bake-scale.ts';
import { scoped, scopedComputed } from '../scope';
import { timeline } from '../store';

export type MotionLevel = 'full' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'off'];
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
export const previewMotion = signal<MotionLevel>('full');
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
