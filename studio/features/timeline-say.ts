// What the timeline says to a screen reader (#2439, docs/decisions/timeline.md §7.6). A clip is named in words by
// timeline-looks.ts clipWords, and its view says whether it is picked. The keys that change something a person cannot
// hear otherwise say it when they act: the clip a key picked, snapping on or off, the tool chosen (the magnetic main
// track already tells it, timeline-gaps.ts). An edit of the timeline that succeeded is said by its operation's word
// (op.<name>, the words the history uses). Words are announced only while a screen reader runs; `said` keeps the last.
import { announce, screenReaderEnabled, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { timelineEditInputs, type RowClip, type TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { clipWords } from './timeline-looks';
import { opDone } from '../api';
import { scoped } from '../scope';
import { selection } from '../store';
import { picksOf } from './feedback';
import { opName } from './history';
import { setParamsView, snapping } from './params';
import { pickedClip, rows } from './timeline-rows';
import type { Tool } from './timeline-tools';

/** The last words the timeline announced. */
export const said = scoped('');

function say(words: string) {
  said.set(words);
  if (untracked(screenReaderEnabled)) announce(words);
}

/** The picked clips on the timeline, each with the track it is on (none on a layer composition). */
function pickedClips(): { clip: RowClip; track?: TimelineRow }[] {
  const r = untracked(rows);
  const s = untracked(selection);
  const ids = [s?.layer, ...picksOf(s).map((p) => p.layer)].filter((id): id is string => !!id);
  if (!r || !ids.length) return [];
  return r.rows.flatMap((row) =>
    row.clips
      .filter((c) => ids.some((id) => pickedClip(id, row.id, c.element) || (!!row.layer && id === row.id)))
      .map((clip) => ({ clip, ...(r.layout === 'tracks' ? { track: row } : {}) })),
  );
}

/** The operations that edit the timeline, read ones aside. */
const EDITS = new Set(Object.keys(timelineEditInputs).filter((n) => n !== 'timeline_rows' && n !== 'clip_stills'));

const onOff = (on: boolean) => tr(on ? 'timeline.say_on' : 'timeline.say_off');

/** Says what is picked on the timeline now (a key that moved the pick calls it). */
export function sayPicked() {
  const picked = pickedClips();
  if (picked.length === 1) say(tr('timeline.say_picked', { what: clipWords(picked[0]!.clip, picked[0]!.track) }));
  else if (picked.length > 1) say(tr('timeline.say_picked_many', { n: picked.length }));
}

/** Turns snapping (the magnet of the play bar, the timeline and the canvas) on or off, and says which. */
export function toggleSnapping() {
  const on = !untracked(snapping);
  setParamsView({ snap: on });
  say(tr('timeline.say_snapping', { state: onOff(on) }));
}

/** Says the tool now on. */
export const sayTool = (tool: Tool) => say(tr(`timeline.tool_${tool}`));

opDone.hear = (name, s) => {
  if (EDITS.has(name)) s.run(() => say(opName(name)));
};
