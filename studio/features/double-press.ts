// When two presses make a double click, or on a touch screen a double tap: one rule for the preview's frame, the
// library and the element list. The second press counts from when the first began (as the systems count a double
// click), within as long as macOS and Windows give one by default, and near where the first landed: a finger lands less
// exactly than a mouse, so a touch screen allows more room.
import { TOUCH } from '../ui/touch';

/** The longest from one press to the next that still makes a double click. */
export const DOUBLE_MS = 500;
/** How far (points) the second press may land from the first. */
export const DOUBLE_SLOP = TOUCH ? 32 : 8;
/** How far (points) a press on the frame may travel and still be a click, not a marquee: a tapping finger moves a
 * little. */
export const DRAG_SLOP = TOUCH ? 12 : 6;

/** Whether this press, on the thing `on` (a row's key), is the second of a double click on the same thing (a responder
 * has no click count of its own, and a touch screen counts every tap as one). */
let lastOn = { on: '', at: 0 };
export function secondPress(on: string, at = Date.now()) {
  const twice = lastOn.on === on && at - lastOn.at < DOUBLE_MS;
  lastOn = twice ? { on: '', at: 0 } : { on, at };
  return twice;
}

/** When the press on the frame now down began (`pressBegins`, as the finger or button goes down): what a double click
 * counts from. */
let began = 0;
export const pressBegins = () => void (began = Date.now());

/** Whether a press on the frame, at `p` and begun at `at`, is the second of a double click there: a second press
 * elsewhere, or a moment later, is a click of its own (it picks, or lets go of the one element picked). */
let lastAt = { x: 0, y: 0, at: 0 };
export function secondPressAt(p: { x: number; y: number }, at = began || Date.now()) {
  const twice = at - lastAt.at < DOUBLE_MS && Math.hypot(p.x - lastAt.x, p.y - lastAt.y) <= DOUBLE_SLOP;
  lastAt = twice ? { x: 0, y: 0, at: 0 } : { ...p, at };
  return twice;
}
