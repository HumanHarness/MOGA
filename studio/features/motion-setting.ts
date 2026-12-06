// How the preview draws motion blur, picked in Settings and kept on this device (runtime/depth.ts): full, as an export
// draws it; fast, no streak on a layer that fills much of the frame (WebKit draws that filter on the CPU: about 5 times
// a frame's cost in the sample's heaviest stretch); off, none. Exports are always full. The preview's baked seconds are
// baked as it draws them (studio/features/bake-preview.ts).
import { signal, Storage } from 'nsh';

export type MotionLevel = 'full' | 'fast' | 'off';
export const MOTION_LEVELS: readonly MotionLevel[] = ['full', 'fast', 'off'];
const KEY = 'moga.preview-motion';

export const previewMotion = signal<MotionLevel>('full');

export function setPreviewMotion(m: MotionLevel) {
  previewMotion.set(m);
  void Storage.setItem(KEY, m);
}

void Storage.getItem(KEY).then((kept) => {
  if (kept && (MOTION_LEVELS as readonly string[]).includes(kept)) previewMotion.set(kept as MotionLevel);
});
