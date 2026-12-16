import type { Region } from '../api';
import { perScope, scoped } from '../scope';
import { layoutDragging } from '../panels';

export type HoveredElement = { layer: string; box: Region } | null;
export const hovered = scoped<HoveredElement>(null);
/** Everything stacked under the pointer on the frame, top first, as the stage last answered a hover: what the
 * right-click menu's 选择图层 lists (preview-menu.ts). */
export type Stack = { scene: string; layers: { layer: string; box: Region }[] };
export const underPointer = scoped<Stack | null>(null);
/** The changed element under the pointer in compare mode; it can exist only on the before side. */
export const diffHovered = scoped<string | null>(null);
const requests = perScope(() => ({ latest: 0 }));

/** The stage or a row may answer after the pointer left it, or after a panel was dragged and released. */
export function beginHover(): number | undefined {
  if (!layoutDragging()) return ++requests().latest;
}

export function showHover(request: number | undefined, element: HoveredElement, stack?: Stack) {
  if (request !== requests().latest || layoutDragging()) return;
  hovered.set(element);
  if (stack) underPointer.set(stack);
}

/** A late leave from one surface must not clear a newer surface's outline. */
export function clearHover(request?: number) {
  const r = requests();
  if (request !== undefined && request !== r.latest) return;
  r.latest++;
  hovered.set(null);
  underPointer.set(null);
  diffHovered.set(null);
}

/** Ask the stage about this canvas at most once per 50 ms. Re-entering can ask immediately. */
export function canvasHover(pick: (x: number, y: number, seq: number) => void) {
  let request: number | undefined;
  let last = -Infinity;
  return {
    move(x: number, y: number) {
      const now = performance.now();
      if (now - last < 50) return;
      const seq = beginHover();
      if (seq === undefined) return;
      last = now;
      request = seq;
      pick(x, y, seq);
    },
    leave() {
      if (request !== undefined) clearHover(request);
      request = undefined;
      last = -Infinity;
    },
  };
}
