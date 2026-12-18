import { timeline } from '../store';
import { tsxFormat } from './tsx-open';

/** A TSX tab can draw before (or without) a timeline. All overlays and pointer
 * conversions must use the dimensions of that same frame. */
export function previewFormat() {
  const format = tsxFormat();
  return format && format.width > 0 && format.height > 0 ? format : timeline();
}
