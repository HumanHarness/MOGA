// A still frame held inside a clip in a composition written in TSX (docs/decisions/media.md#freeze): the frame a video
// shows at a moment, held for a while, as an editor's frame hold does. The held stretch is a clip of its own playing the
// same file at speed 0 (its source time is its speed integrated over time, so it stays on that frame), cut in where the
// frame is; what the clip showed after that moment comes on that much later. At the clip's last frame nothing comes
// after it, and at its first the whole clip comes later. Only the clip itself moves: a composition of layers has no
// ripple. Pure: ops/registry/tsx-speed.ts reads and writes the file.
import { fpsOf, freeId, timeSource, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { findElement, swapAt } from './tsx-attr.ts';
import { clockInSeconds, numberOf, playedIn, round, SAME, shiftKeys, timeEdit, windowOf } from './tsx-time.ts';
import type { Refusal } from './error-code.ts';
import { inlineShared } from './tsx-shared.ts';

/** The longest hold, in seconds. */
export const MAX_HOLD = 3600;

/** Where a hold went: the held clip, and the clip that came on later (none at its end). */
export type Frozen = { tree: TsxTree; element: string; later: string | null };

/** The tree with the frame the video `element` shows at `at` (seconds on the composition's clock) held for `duration`
 * seconds, or why it cannot be. A clip has a time of its own (format 2.0): the held one is a copy of it beside it. */
export function freezeFrame(tree: TsxTree, element: string, at: number, duration: number): Frozen | Refusal {
  const fps = fpsOf(tree);
  const frame = 1 / fps;
  if (!Number.isFinite(duration) || duration < frame - SAME || duration > MAX_HOLD)
    return { code: 'param/invalid_value', args: { name: 'duration' }, why: `a hold lasts from a frame to ${MAX_HOLD} s` };
  const f = findElement(tree, element);
  if ('why' in f) return f;
  if (f.el.tag !== 'Video')
    return { code: 'timeline/wrong_kind', args: { id: f.el.id }, why: `\`${f.el.id}\` is a <${f.el.tag}>: only a <Video> holds a frame` };
  if (f.el.attrs.time !== undefined)
    return {
      code: 'timeline/time_written',
      args: { id: f.el.id },
      why: `\`${f.el.id}\`'s time is remapped (time): hold a frame with two keyframes of the same time`,
    };
  if (numberOf(f.el, 'speed') === null)
    return {
      code: 'timeline/time_written',
      args: { id: f.el.id },
      why: `\`${f.el.id}\`'s speed is keyed: hold a frame with a stretch of speed 0 in its keyframes`,
    };
  const w = windowOf(tree, f.path);
  if ('why' in w) return w;
  if (at < w.start - SAME || at > w.end + SAME)
    return { code: 'timeline/cut_outside', args: { id: f.el.id }, why: `\`${f.el.id}\` runs ${round(w.start)}–${round(w.end)} s: hold a frame inside it` };
  // the frame it shows at `at`; at its end, the last one it shows
  const where = at - w.start < frame - SAME ? 'first' : w.end - at < frame - SAME ? 'last' : 'inside';
  const cut = where === 'first' ? 0 : where === 'last' ? w.end - w.start - frame : at - w.start;
  const from = where === 'first' ? w.start : where === 'last' ? w.end : at;
  const parent = f.path.slice(0, -1);
  const siblings = (list: TsxTree['root']) =>
    parent.length > 1 ? (findElement({ ...tree, root: list }, parent.join('/')) as { el: TsxEl }).el.children : list[0]!.children;
  let later: string | null = null;
  if (where === 'inside') {
    const r = timeEdit(tree, { edit: 'split', element: f.path.join('/'), at });
    if (!r.ok) return r;
    tree = r.tree;
    const list = siblings(tree.root);
    later = list[list.findIndex((s) => s.id === f.el.id) + 1]!.id;
  } else if (where === 'first') later = f.el.id;
  if (later) {
    const r = timeEdit(tree, { edit: 'move', elements: [[...parent, later].join('/')], by: duration });
    if (!r.ok) return r;
    tree = r.tree;
  }
  // named as a cut is (core/tsx-time.ts split), after the cut has taken its own name
  const id = freeId(f.el.id, new Set(siblings(tree.root).map((s) => s.id)));
  // the held copy plays from the cut: keys shared from a file's const are its own, moved with the rest
  const own = clockInSeconds(inlineShared(tree, f.el), fps);
  const shown = playedIn(own, shiftKeys(own, -cut), cut) as Record<string, string>;
  const held: TsxEl = {
    ...f.el,
    id,
    attrs: { ...shown, start: timeSource(own, 'start', from - w.parentStart, fps), duration: timeSource(own, 'duration', duration, fps), speed: '{0}' },
  };
  // in after the clip it is cut from, before what comes on later
  const before = where === 'first' ? null : f.el.id;
  const place = (list: TsxEl[]) =>
    before ? list.flatMap((s) => (s.id === before ? [s, held] : [s])) : list.flatMap((s) => (s.id === later ? [held, s] : [s]));
  const root = swapAt(tree.root, parent, (p) => ({ ...p, children: place(p.children) }));
  return { tree: { ...tree, root }, element: id, later };
}
