import type { Region } from '../api';
import { here, perScope, scoped } from '../scope';
import { layoutDragging } from '../panels';

export type HoveredElement = { layer: string; box: Region } | null;
export const hovered = scoped<HoveredElement>(null);
/** Everything stacked under the pointer on the frame, top first, as the stage last answered a hover: what the
 * right-click menu's 选择图层 lists (preview-menu.ts). */
export type Stack = { scene: string; layers: { layer: string; box: Region }[] };
export const underPointer = scoped<Stack | null>(null);
/** The changed element under the pointer in compare mode; it can exist only on the before side. */
export const diffHovered = scoped<string | null>(null);
const requests = perScope((): { latest: number; again?: () => void } => ({ latest: 0 }));

/** The stage or a row may answer after the pointer left it, or after a panel was dragged and released. */
export function beginHover(): number | undefined {
  if (!layoutDragging()) return ++requests().latest;
}

export function showHover(request: number | undefined, element: HoveredElement, stack?: Stack) {
  if (request !== requests().latest || layoutDragging()) return;
  hovered.set(element);
  if (stack) underPointer.set(stack);
}

/** The surface the pointer rests on, and how it asks again what is under it; until the answer given is called. */
export function rests(again: () => void) {
  const r = requests();
  r.again = again;
  return () => {
    if (r.again === again) r.again = undefined;
  };
}

/** The picture changed under a pointer that did not move (another frame, a load): what is there now is asked for. */
export const hoverAgain = () => requests().again?.();

/** The pointer moved where the surface it rested on cannot hear it: nothing is outlined until that surface has it again. */
export function restLost() {
  requests().again = undefined;
  clearHover();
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

/** Ask the stage about this canvas at most once per 50 ms. Re-entering can ask immediately. A move inside the 50 ms is
 * not dropped but asked once the 50 ms are over, at the latest point: the pointer (or a card carried over the frame)
 * that stops there is outlined for where it is, not for where it was a moment before. While the pointer rests, the same
 * point is asked again when the picture changes under it (hoverAgain); `rest` only notes where it is. */
export function canvasHover(pick: (x: number, y: number, seq: number) => void) {
  let request: number | undefined;
  let last = -Infinity;
  let at: { x: number; y: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let point: { x: number; y: number } | null = null;
  let gone: (() => void) | undefined;
  // the late ask runs in this preview's scope, as a move does (bind)
  const w = here();
  const ask = () => {
    timer = undefined;
    const p = at;
    if (!p) return;
    const seq = beginHover();
    if (seq === undefined) return;
    at = null;
    last = performance.now();
    request = seq;
    pick(p.x, p.y, seq);
  };
  const soon = () => {
    at = point;
    const wait = 50 - (performance.now() - last);
    if (wait <= 0) return ask();
    // a clear since (playing began) takes the waiting ask with it
    const { latest } = requests();
    clearTimeout(timer);
    timer = setTimeout(() => w.run(() => requests().latest === latest && ask()), wait);
  };
  const rest = (x: number, y: number) => {
    point = { x, y };
    gone = rests(soon);
  };
  return {
    rest,
    move(x: number, y: number) {
      rest(x, y);
      soon();
    },
    leave() {
      gone?.();
      gone = undefined;
      point = null;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      at = null;
      if (request !== undefined) clearHover(request);
      request = undefined;
      last = -Infinity;
    },
  };
}
