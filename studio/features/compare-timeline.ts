// What compare mode's timeline shows of a change and which part of it is looked at (docs/decisions/timeline.md#compare).
// The panel (timeline-compare.tsx) and the frames (compare.tsx) read it: a change looked at on one is on the other. Its
// rows are compare-rows.ts.
import { batch, Storage, untracked, type ScrollRef, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { bind, onScope, perScope, scoped, scopedComputed } from '../scope';
import { playhead, playing, selection, tell } from '../store';
import { changesInOrder, countKinds, markMoment, markSpan, shownRows, type Mark, type MarkKind } from './compare-marks';
import { compareLayout, contentShifts, marked, timelineCompares } from './compare-rows';
import { stepUnits } from './diff-status';
import { pickLayer, picksOf, playFrom, seek } from './feedback';
import { focused } from './review';
import { scrollTimeTo, shownLength, viewFrom } from './timeline-view';

/** 只看改动. */
export const onlyChanges = scoped(true);
/** The kinds left out by a press on their count; what only follows is, at first. */
export const hiddenKinds = scoped<ReadonlySet<MarkKind>>(new Set<MarkKind>(['follows']));
/** Playing repeats the change looked at. */
export const loopLooked = scoped(false);
/** Layers opened to the rows inside them, and marks opened to their values. */
export const openInside = scoped<ReadonlySet<string>>(new Set<string>());
export const openValues = scoped<ReadonlySet<string>>(new Set<string>());
export const toggled = <T>(s: ReadonlySet<T>, x: T): ReadonlySet<T> => (s.has(x) ? new Set([...s].filter((y) => y !== x)) : new Set([...s, x]));

/** Old places over the new ones in one row, or before and after in two: per kind of composition, on this device. */
export type Drawing = 'one' | 'two';
type Drawings = Record<TimelineRows['layout'], Drawing>;
const DRAWING_KEY = 'moga.compare-timeline';
const drawings = scoped<Drawings>({ layers: 'one', tracks: 'two' });
onScope(
  (w) =>
    void Storage.getItem(DRAWING_KEY).then((v) => {
      const kept = /^(one|two) (one|two)$/.exec(v ?? '');
      if (kept) drawings.of(w).set({ layers: kept[1] as Drawing, tracks: kept[2] as Drawing });
    }),
);
export const drawing = () => drawings()[compareLayout()];
export function setDrawing(d: Drawing) {
  const next = { ...drawings(), [compareLayout()]: d };
  drawings.set(next);
  void Storage.setItem(DRAWING_KEY, `${next.layers} ${next.tracks}`);
}

export const kindCounts = scopedComputed(() => countKinds(marked()));
export const compareShown = scopedComputed(() =>
  shownRows(marked(), { layout: compareLayout(), only: onlyChanges(), hidden: hiddenKinds(), looked: looked(), open: openInside() }),
);
/** The changes ‹ and › go through, in time order. */
export const inOrder = scopedComputed(() => changesInOrder(marked(), contentShifts(), hiddenKinds()));
export const markOf = (id: string | null) =>
  id
    ? marked()
        .flatMap((r) => r.marks)
        .find((m) => m.id === id)
    : undefined;
/** The change looked at: what is picked, on the panel, a frame or the layer list, else what the history opened. */
export const lookedMark = () => {
  const picks = picksOf(selection());
  if (picks.length > 1) return undefined;
  return markOf(picks[0]?.layer ?? stepUnits().find((u) => u.id === focused())?.layer ?? null);
};
export const looked = () => lookedMark()?.id ?? null;
/** A little before the change looked at to its end, while playing repeats it. */
export const lookedLoop = () => {
  const m = loopLooked() && timelineCompares() ? lookedMark() : undefined;
  if (!m?.kind) return null;
  const s = markSpan(m, contentShifts());
  return { from: Math.max(0, s.start - 0.3), to: s.end };
};

/** The panel's rows as laid out, to bring one into view. */
export const laidRows = perScope(() => ({ rows: new Map<string, ViewRef>(), view: undefined as ScrollRef | undefined, offset: 0 }));
/** The row of an element's change comes into view, once it is laid out: one left out until it was looked at is not yet. */
export function revealMark(id: string) {
  const own = laidRows();
  const m = untracked(() => markOf(id));
  const at = m && (m.after ?? m.before)?.row;
  if (at === undefined) return;
  setTimeout(
    bind(() => {
      const [row, view] = [own.rows.get(at), own.view];
      if (!row || !view) return;
      void Promise.all([view.measure(), row.measure()]).then(([box, r]) => {
        if (!box || !r || own.rows.get(at) !== row) return;
        const top = own.offset + r.pagePosition.y - box.pagePosition.y;
        const below = top + r.bounds.size.height - box.bounds.size.height;
        if (top < own.offset) view.scrollTo({ y: Math.max(0, top), animated: false });
        else if (below > own.offset) view.scrollTo({ y: below, animated: false });
      });
    }),
    0,
  );
}

/** Looks at a mark: outlined on both frames, the playhead (unless `stay`) where the two sides differ. */
export function look(m: Mark, stay = false) {
  const play = untracked(playing);
  batch(() => {
    pickLayer('', m.id);
    if (stay) return;
    const loop = untracked(lookedLoop);
    const at = play && loop ? loop.from : markMoment(m, untracked(contentShifts));
    if (play) {
      playhead.set(at);
      playFrom.set(untracked(playFrom) + 1);
    } else seek(at);
    if (at < untracked(viewFrom) || at > untracked(viewFrom) + untracked(shownLength)) scrollTimeTo(at - untracked(shownLength) / 3);
  });
  revealMark(m.id);
}
/** The change before (-1) or after (1) the one looked at, around the ends. */
export function stepChange(d: 1 | -1) {
  const list = untracked(inOrder);
  if (!list.length) return;
  const i = list.findIndex((m) => m.id === untracked(looked));
  look(list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length]!);
}
/** The mark of what a press on a frame landed on: `ids` as the stage names it, its own id then what holds it, innermost
 * first. The innermost the change did something to, else the innermost with a row. */
export function markNamed(ids: readonly string[]): Mark | undefined {
  const all = untracked(marked).flatMap((r) => r.marks);
  const found = ids.flatMap((_, i) => {
    const path = ids.slice(i).toReversed().join('/');
    return all.find((m) => m.id === path || m.id.endsWith(`/${path}`)) ?? [];
  });
  return found.find((m) => m.kind) ?? found[0];
}

const STEPS: Record<string, 1 | -1> = { 'pick-prev-clip': -1, 'pick-next-clip': 1, 'pick-clip-up': -1, 'pick-clip-down': 1 };
const EDITS =
  /^(hide|centre|fit-|magnetic$|delete$|forward-delete$|ripple-|layer-|trim-|move-|split|duplicate$|group$|ungroup$|nudge-|insert-gap$|cut$|paste-|separate-audio$|shape-tool$|pen$|tool-)/;
/** What a key does while two versions are compared: the keys that go from clip to clip go from change to change, and
 * those that edit say why they do not. False: what it always does. */
export function compareKey(action: string): boolean {
  if (!untracked(timelineCompares)) return false;
  const d = STEPS[action];
  if (d) stepChange(d);
  else if (EDITS.test(action)) tell(tr('compare.read_only'));
  else return false;
  return true;
}
