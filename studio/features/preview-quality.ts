// How the preview is drawn, picked in the preview's header (preview-quality-menu.tsx) and kept on this device. Exports
// are always full.
// - Motion blur (runtime/depth.ts): full, as an export draws it; fast, no streak on a layer that fills much of the
//   frame (WebKit draws that filter on the CPU: about 5 times a frame's cost in the sample's heaviest stretch); off.
//   Fast unless picked otherwise on a Mac, where the preview's seconds bake as it is drawn (moga-capture), so they
//   play and bake lighter, and in WebKit on the web (Safari, an iPad), where the stage shares the UI's thread; elsewhere full.
// - Resolution: each composition remembers one scale for live code drawing buffers and baked seconds.
// - Whether the seconds ahead of the playhead bake while it plays (bake-preview.ts; on by default on a Mac, `false` in
//   `moga.bake-while-playing` turns it off, with no control yet), so each time through plays smoother: on an M3 with
//   fast blur, MOGA 宣传片 from 0:40 played 32 %, 82 % and 98 % of its frames baked in passes 1 to 3, the slowest
//   second 35, 54 and 60 fps (46 with it off); with full blur it bakes too slowly to catch up (#679).
// - How much disk the baked seconds may take (Settings): past it the least recently used go (ops/registry/bake.ts).
import { platform, signal, Storage } from 'nsh';
import { bakeSize, PREVIEW_SCALES } from '../../core/bake-scale.ts';
import { projectId } from '../api';
import { scoped, scopedComputed } from '../scope';
import { composition, info, timeline } from '../store';

export type MotionLevel = 'full' | 'fast' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'fast', 'off'];
export type Resolution = keyof typeof PREVIEW_SCALES;
export const RESOLUTIONS = Object.keys(PREVIEW_SCALES) as Resolution[];
const resolutionOf = (value: string | null) => RESOLUTIONS.find((r) => r === value);

/** The web version in WebKit (Safari, and every browser on an iPad or iPhone): the preview's stage shares the page's
 * thread there (no out-of-process frames), so what its blur costs, live or baking, the UI pays. */
export const sharedThread =
  platform.os === 'web' &&
  typeof navigator !== 'undefined' &&
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent);
export const previewMotion = signal<MotionLevel>(platform.os === 'macos' || sharedThread ? 'fast' : 'full');
/** The fitted frame in device pixels relative to the composition, and the pixel ratio used to measure it. */
export type PreviewFit = { share: number; dpr: number };
export const shownFit = scoped<() => PreviewFit | null>(() => null);
/** The project already lists composition sizes while a newly opened tab is waiting for its timeline. */
export const previewFilm = scopedComputed(() => {
  const name = composition();
  const tl = timeline();
  if (!name || tl?.composition === name) return tl;
  const project = info();
  return project && (!projectId() || project.id === projectId()) ? (project.compositions.find((c) => c.name === name) ?? null) : null;
});
const oldPreference = Storage.getItem('moga.preview-resolution').then(resolutionOf, () => undefined);
const legacyResolution = signal<Resolution>('full');
void oldPreference.then((r) => r && legacyResolution.set(r));

function resolutionEntry(key: string) {
  return { key, value: signal<Resolution | null>(null), loading: false };
}
const resolutions = new Map<string, ReturnType<typeof resolutionEntry>>();
const currentEntry = scopedComputed(() => {
  const project = projectId() || info()?.id;
  const name = composition();
  if (!project || !name) return null;
  const key = 'moga.preview-resolution.' + JSON.stringify([project, name]);
  const entry = resolutions.get(key) ?? resolutionEntry(key);
  resolutions.set(key, entry);
  return entry;
});

export const previewResolution = scopedComputed(() => currentEntry()?.value() ?? (composition() ? null : legacyResolution()));
export const previewScale = () => PREVIEW_SCALES[previewResolution() ?? 'full'];

/** Open the stored choice at the first valid fit. Capture both the entry and the fit before the read:
 * a resize or a different composition opening while storage answers belongs to another decision. */
export function openPreviewResolution() {
  const entry = currentEntry();
  if (!entry || entry.value() || entry.loading) return;
  const fit = shownFit()();
  if (!fit) return;
  const initial = RESOLUTIONS.find((r) => PREVIEW_SCALES[r] <= fit.share) ?? 'sixteenth';
  entry.loading = true;
  void Promise.all([Storage.getItem(entry.key).catch(() => null), oldPreference]).then(([stored, old]) => {
    if (entry.value()) return; // the person picked while storage was answering
    const chosen = resolutionOf(stored) ?? old ?? initial;
    entry.value.set(chosen);
    if (stored !== chosen) void Storage.setItem(entry.key, chosen);
  });
}
/** The numbers behind the quality chip, once the frame has been measured. */
export const bakeDetails = scopedComputed(() => {
  const fit = shownFit()();
  const film = previewFilm();
  if (!fit || !film?.width || !film.height || !previewResolution()) return null;
  const scale = previewScale();
  return {
    ...fit,
    fittedWidth: Math.round(film.width * fit.share),
    fittedHeight: Math.round(film.height * fit.share),
    scale,
    ...bakeSize(film.width, film.height, scale),
  };
});

export const bakeWhilePlaying = signal(platform.os === 'macos');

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
  const entry = currentEntry();
  if (!entry) return;
  entry.value.set(r);
  void Storage.setItem(entry.key, r);
}

void Storage.getItem('moga.preview-motion').then((kept) => {
  if (kept && (MOTION_LEVELS as readonly string[]).includes(kept)) previewMotion.set(kept as MotionLevel);
});
void Storage.getItem('moga.bake-cache').then((kept) => {
  if (kept && BAKE_CACHES.includes(Number(kept))) bakeCache.set(Number(kept));
});
void Storage.getItem('moga.bake-while-playing').then((kept) => {
  if (kept === 'true' || kept === 'false') bakeWhilePlaying.set(kept === 'true');
});
