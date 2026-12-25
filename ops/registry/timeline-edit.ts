// The timeline's operations (docs/decisions/timeline.md §5), each one commit keeping §3; inputs: core/timeline-edit-rpc.ts.
import { type Project } from '../project.ts';
import * as history from '../history.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Doc, Layer, Time } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';
import { readTsx, editTsx } from './tsx-run.ts';
import { tsxTimelineRows } from './tsx-read.ts';
import { tsxTrim, tsxMove, tsxDelete, tsxSplit } from './tsx-tracks.ts';
import { tsxSetLayers } from './tsx-layers.ts';
import { tsxMoveKeyframes, tsxDeleteKeyframes, tsxEaseKeyframes } from './tsx-timeline.ts';
import { tsxPasteKeyframes } from './tsx-paste.ts';

/** An element found in a document, with its window on the composition's clock in frames. */
export type Placed = {
  el: Layer;
  list: Layer[];
  offset: number;
  from: number;
  to: number;
  inSequence: boolean;
};

/** A time in frames as the document writes it: seconds when that is exact to the millisecond, else "<n>f". */
export const timeOf = (frames: number, fps: number): Time => {
  const s = frames / fps;
  return Math.abs(s * 1000 - Math.round(s * 1000)) < 1e-6 ? Math.round(s * 1000) / 1000 : `${frames}f`;
};

/** The next free id for a part of `id` (a part of a part counts on from the first: a-2 gives a-3), and its number. */
export function partId(id: string, taken: { has(id: string): boolean }): [string, number] {
  const stem = id.replace(/-\d+$/, '');
  let n = 2;
  while (taken.has(`${stem}-${n}`)) n++;
  return [`${stem}-${n}`, n];
}

/** The element named by id or name. */
export function find(placed: Map<string, Placed>, ref: string): Placed {
  const p = placed.get(ref) ?? [...placed.values()].find((x) => x.el.name === ref);
  if (!p) throw coded('element/missing', { id: ref }, `no element "${ref}" in the composition (elements: ${[...placed.keys()].slice(0, 30).join(', ')})`);
  return p;
}

/** Refuses when a value this change reads differs between the composition at `base` and now. */
export function checkBase(p: Project, composition: string, base: string | undefined, read: (d: Doc) => unknown) {
  if (base === undefined || base === history.head(p)?.id) return;
  let then: Doc;
  try {
    then = history.show(p, base, `compositions/${composition}.json`) as Doc;
  } catch (e) {
    throw new Error(`cannot read ${composition} at ${base}: ${(e as Error).message}`);
  }
  const now = p.get('compositions', composition) as Doc;
  if (JSON.stringify(read(then)) !== JSON.stringify(read(now)))
    throw coded(
      'timeline/changed',
      { composition },
      `what this changes in ${composition} was changed since ${base} (by another device or an agent): read it again and redo the change`,
    );
}

export const TIMELINE_EDIT_OPERATIONS: Operation[] = [
  rpcOperation('timeline_rows', {
    fr: 'FR1',
    description:
      "The Studio's timeline panel: a composition's rows, top first, each with its clips (element, type, its label colour and the composition it shows if any, start and end in seconds of the composition). A track composition gives its tracks (numbered from the bottom, with name, off, muted, locked, sync and keyframe counts per clip); a layer composition one row per element, in draw order. version: the history commit it was read at, the base of the edits the panel sends.",
    run: readTsx(tsxTimelineRows),
  }),
  rpcOperation('trim_elements', {
    fr: 'FR1',
    description:
      'Trim elements as on a timeline: move where they start (edge head) or end (edge tail), by an amount (by, signed: seconds, "12f") or to a composition time (to). A head trim keeps everything at its time: what a video, sound or nested composition shows from (in) moves by as much, and keyframes stay where they were on the clock (those outside the element are kept, not played). In a track composition an element may not run into the next one on its track, unless ripple: then (one element) everything after it on the tracks that sync moves by as much, closing or opening the gap, and a head trim keeps where it starts. Refused past the end of what a nested composition can show (unless it loops or holds), onto a locked track, or past the other edge. base: the version it was worked out on, as every timeline operation takes. Answers each element\'s new window (and with ripple the ones it moved).',
    mutates: true,
    run: editTsx(tsxTrim),
  }),
  rpcOperation('move_elements', {
    fr: 'FR1',
    description:
      "Move elements along the timeline as a drag does: all by the same number of frames (by, signed), their keyframes with them; track (track compositions): onto that track too; row (layer compositions, one element): into the row of that element, above it when moved up, below when moved down (draw order), and into its group layer or out of its own. One change. Where one element lands on others of its track (track compositions): overwrite takes out what it covers (trimming what it covers in part, cutting in two what it covers in the middle); insert pushes what is at or after where it lands, on its track and the tracks that sync, later by its length (cutting in two what it lands inside). Refused before the composition's start, on or onto a locked track, on a locked element (or one overwrite or insert would change), for a part of a sequence, or when it would run an element into another on its track. base: the version it was worked out on. Answers each element's new window (and what overwrite or insert changed: taken out, moved).",
    mutates: true,
    run: editTsx(tsxMove),
  }),
  rpcOperation('delete_elements', {
    fr: 'FR1',
    description:
      "Delete elements as the timeline's Delete does, in one change (one undo brings them all back). ripple (Shift+Delete, track compositions only): what comes after each on every track that syncs (and its own) moves earlier by its length, closing the gap. Refused on a locked track or element (or, with ripple, when it would move a locked one or run an element into another), and for a part of a sequence. base: the version it was worked out on. With cut, only top-level layers can be deleted and fromVersion keeps the source for paste_elements. Answers the elements deleted (and with ripple the ones it moved).",
    mutates: true,
    run: editTsx(tsxDelete),
  }),
  rpcOperation('split_element', {
    fr: 'FR1',
    description:
      "Split an element in two at a composition time (at, strictly inside it), as B does on the timeline: the element ends there and a copy of it (id <id>-2, or the next free number) starts there, on the same track (track composition) or as the row right above it (layer composition), showing on from where the first stopped (a video's, sound's or nested composition's in moves on by as much). Layer splits divide linear and speed curves at the playhead and rebase the second part’s keyframes. Curves that need the original endpoints keep them beyond the visible edges so their motion continues. Refused at or outside its edges, on a locked track or element, inside a sequence, or on a composition nested inline. base: the version it was worked out on. Answers both elements' windows and the new id (added).",
    mutates: true,
    run: editTsx(tsxSplit),
  }),
  rpcOperation('set_layers', {
    fr: 'FR1',
    description:
      "Set the timeline's layer row switches and layer label colour of elements: off (neither drawn nor heard), solo (while any element of the same list is solo, only the solo ones are drawn and heard), muted (its sound not heard), locked (the timeline operations refuse to change it; no frame changes) and label (one of the eight labels; null: its kind's own). They are in the composition, so renders and exports keep them as the preview shows them. A switch set to false is taken out. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxSetLayers),
  }),
  rpcOperation('move_keyframes', {
    fr: 'FR1',
    description:
      "Move keyframes as picked on the timeline: each named by its element, value (element_params' name) and moment t (seconds from the element's start), all by the same number of frames (by, signed); copy: true copies them there instead, leaving them where they were too. Several values and elements in one change. A keyframe may go before the element's start or after its end, as in After Effects: it still shapes the value the element shows. Refused onto a keyframe of the same value that does not move (copying: onto any), or on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxMoveKeyframes),
  }),
  rpcOperation('paste_keyframes', {
    fr: 'FR1',
    description:
      "Paste keyframes copied on the timeline: each named by its element, value (element_params' name), the moment t it was copied from (seconds on the composition's clock), its value v and ease as element_params gives a stop. The earliest goes at at (seconds on the composition's clock, the playhead), the rest as far after as they were; onto elements when given (each taking every value copied), else each onto the element it came from. A keyframe already on that frame of the value is replaced; one may land before an element's start or after its end. One change. Refused onto an element without that value, with a value the value cannot take, or on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxPasteKeyframes),
  }),
  rpcOperation('delete_keyframes', {
    fr: 'FR1',
    description:
      "Delete keyframes as picked on the timeline: each named by its element, value (element_params' name) and moment t (seconds from the element's start). Several values and elements in one change; a value left with none rests where it was set. Refused on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxDeleteKeyframes),
  }),
  rpcOperation('ease_keyframes', {
    fr: 'FR1',
    description:
      "Set the ease into keyframes as picked on the timeline: each named by its element, value (element_params' name) and moment t (seconds from the element's start); ease shapes the move into each from the keyframe before it (a value's first keyframe has none to ease from, and keeps it for when one goes in before). Several values and elements in one change. Refused on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxEaseKeyframes),
  }),
];
