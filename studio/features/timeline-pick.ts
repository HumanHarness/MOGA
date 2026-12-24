// Picking clips on the timeline panel (docs/decisions/timeline.md §7.1): a press picks a clip alone, Ctrl/⌘ adds it to the
// pick or takes it out, Shift picks every clip in the rectangle of time and rows from the last press to this one.
import { untracked } from 'nsh';
import { scoped, scopedComputed } from '../scope';
import { selection } from '../store';
import { togglesOne, type Held } from '../ui/held';
import { elementsOf, pickMany, toggleLayer } from './feedback';
import { clipsBetween } from './key-pick';
import { pickClip } from './timeline-depth';
import { rows } from './timeline-rows';

const picked = scopedComputed(() => new Set(elementsOf(selection()).map((p) => p.layer)));
/** A clip as the pick names it, by its path or (picked on the preview) its own id; undefined when it is not picked. */
const pickedAs = (row: string, element: string) => [element, element.slice(element.startsWith(`${row}/`) ? row.length + 1 : 0)].find((id) => picked().has(id));
/** Whether a clip on a row is among what is picked, however many are. */
export const clipPicked = (row: string, element: string) => !!pickedAs(row, element);

/** The clip pressed last without Shift: where the rectangle Shift picks starts. */
const last = scoped<string | null>(null);

/** A press on a clip that did not move, with the keys held. Whether it picked the clip alone. */
export function pressClip(row: string, element: string, held: Held, camera: boolean): boolean {
  const from = untracked(last);
  const between = held?.shift && from ? clipsBetween(untracked(rows)?.rows ?? [], from, element) : [];
  if (between.length) {
    pickMany(between.map((layer) => ({ scene: '', layer })));
    return false;
  }
  last.set(element);
  if (held?.shift || togglesOne(held)) {
    toggleLayer('', untracked(() => pickedAs(row, element)) ?? element);
    return false;
  }
  pickClip(element, camera);
  return true;
}
