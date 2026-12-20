import { scoped } from '../scope';
import { timeline } from '../store';
import { tsxFormat } from './tsx-open';

/** The format reported by the stage's `loaded` message, used when TSX attributes are omitted or computed. */
export const stageFormat = scoped<{ width: number; height: number; fps: number; duration: number } | null>(null);

export function noteStageFormat(m: { width?: number; height?: number; fps?: number; duration?: number } | null) {
  stageFormat.set(
    m && typeof m.width === 'number' && m.width > 0 && typeof m.height === 'number' && m.height > 0
      ? { width: m.width, height: m.height, fps: m.fps || 30, duration: m.duration || 0 }
      : null,
  );
}

/** A TSX tab can draw before (or without) a timeline. All overlays and pointer
 * conversions must use the dimensions of that same frame. */
export function previewFormat() {
  const format = tsxFormat();
  if (format && format.width > 0 && format.height > 0) return format;
  const loaded = stageFormat();
  if (loaded && loaded.width > 0 && loaded.height > 0) return loaded;
  return timeline();
}
