// A still frame held inside a clip in a composition written in TSX (docs/decisions/media.md#freeze): the frame a video
// shows at a moment, held for a while, as an editor's frame hold does. The held stretch is a clip of its own playing the
// same file at speed 0 (its source time is its speed integrated over time, so it stays on that frame), cut in where the
// frame is; what the clip showed after that moment comes on that much later. At the clip's last frame nothing comes
// after it, and at its first the whole clip comes later. Only the clip itself moves: a composition of layers has no
// ripple. Pure: ops/registry/tsx-speed.ts reads and writes the file.
import { freeId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { findElement, swapAt } from './tsx-attr.ts';
import { clocked, isClock, numberOf, round, SAME, shiftChildren, shiftKeys, timeEdit, windowOf } from './tsx-time.ts';

/** The longest hold, in seconds. */
export const MAX_HOLD = 3600;

const num = (n: number) => `{${round(n)}}`;

/** Where a hold went: the held clip's element and its time group, and the clip that came on later (none at its end). */
export type Frozen = { tree: TsxTree; element: string; group: string; later: string | null };

/** The tree with the frame the video `element` shows at `at` (seconds on the composition's clock) held for `duration`
 * seconds, or why it cannot be. */
export function freezeFrame(tree: TsxTree, element: string, at: number, duration: number): Frozen | { why: string } {
  const fps = numberOf(tree.root[0]!, 'fps') ?? 30;
  const frame = 1 / fps;
  if (!Number.isFinite(duration) || duration < frame - SAME || duration > MAX_HOLD) return { why: `a hold lasts from a frame to ${MAX_HOLD} s` };
  const f = findElement(tree, element);
  if ('why' in f) return f;
  if (f.el.tag !== 'Video') return { why: `\`${f.el.id}\` is a <${f.el.tag}>: only a <Video> holds a frame` };
  if (f.el.attrs.time !== undefined) return { why: `\`${f.el.id}\`'s time is remapped (time): hold a frame with two keyframes of the same time` };
  if (numberOf(f.el, 'speed') === null) return { why: `\`${f.el.id}\`'s speed is keyed: hold a frame with a stretch of speed 0 in its keyframes` };
  const c = clocked(tree, [f.path.join('/')]);
  if ('why' in c) return c;
  tree = c.tree;
  const g = findElement(tree, c.names[0]!);
  if ('why' in g) return g;
  if (!isClock(g.el)) return { why: `\`${f.el.id}\` shares its time with what is beside it in \`${g.el.id}\`: group it alone first` };
  const w = windowOf(tree, g.path);
  if ('why' in w) return w;
  if (at < w.start - SAME || at > w.end + SAME) return { why: `\`${f.el.id}\` runs ${round(w.start)}–${round(w.end)} s: hold a frame inside it` };
  // the frame it shows at `at`; at its end, the last one it shows
  const where = at - w.start < frame - SAME ? 'first' : w.end - at < frame - SAME ? 'last' : 'inside';
  const cut = where === 'first' ? 0 : where === 'last' ? w.end - w.start - frame : at - w.start;
  const from = where === 'first' ? w.start : where === 'last' ? w.end : at;
  const parent = g.path.slice(0, -1);
  const siblings = (list: TsxTree['root']) =>
    parent.length > 1 ? (findElement({ ...tree, root: list }, parent.join('/')) as { el: TsxEl }).el.children : list[0]!.children;
  let later: string | null = null;
  if (where === 'inside') {
    const r = timeEdit(tree, { edit: 'split', element: g.path.join('/'), at });
    if (!r.ok) return r;
    tree = r.tree;
    const list = siblings(tree.root);
    later = list[list.findIndex((s) => s.id === g.el.id) + 1]!.id;
  } else if (where === 'first') later = g.el.id;
  if (later) {
    const r = timeEdit(tree, { edit: 'move', elements: [[...parent, later].join('/')], by: duration });
    if (!r.ok) return r;
    tree = r.tree;
  }
  // named as a cut is (core/tsx-time.ts split), after the cut has taken its own name: its element under a name of its own, its group after it
  const names = new Set(siblings(tree.root).map((s) => s.id.replace(/@time(-\d+)?$/, '')));
  const id = freeId(g.el.children[0]!.id, names);
  const video = shiftChildren(g.el, -cut)[0]!;
  const held: TsxEl = {
    ...g.el,
    id: `${id}@time`,
    attrs: { ...shiftKeys(g.el, -cut), start: num(from - w.parentStart), duration: num(duration) },
    children: [{ ...video, id, attrs: { ...video.attrs, speed: '{0}' } }],
  };
  // in after the clip it is cut from, before what comes on later
  const before = where === 'first' ? null : g.el.id;
  const place = (list: TsxEl[]) =>
    before ? list.flatMap((s) => (s.id === before ? [s, held] : [s])) : list.flatMap((s) => (s.id === later ? [held, s] : [s]));
  const root = swapAt(tree.root, parent, (p) => ({ ...p, children: place(p.children) }));
  return { tree: { ...tree, root }, element: id, group: held.id, later: later && (later === g.el.id ? g.el.children[0]!.id : later.replace(/@time$/, '')) };
}
