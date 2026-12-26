// New elements on the timeline (docs/decisions/timeline.md §7.3): the ＋ adds a text, a shape, an adjustment element or
// an empty composition at the playhead, and the library's videos, pictures, sounds and compositions are dropped in at the
// drop time; on a track (up to the nearest free one, as a paste goes) or above a row; one change, one undo. Part of the
// operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxAddElements } from './tsx-add.ts';

export const TIMELINE_ADD_OPERATIONS: Operation[] = [
  rpcOperation('add_elements', {
    fr: 'FR1',
    description:
      "Add elements as the timeline's ＋ and a drop from the library do, in one change. Each item is a package (a shared layer from an imported layer package, \"@scope/name\": it plays for its own length with its keyframes; TSX compositions), a kind (a text, centred, or on a track after another text in that text's look, its words and time its own; a shape, a rectangle a quarter of the frame; an adjustment element, grading what is drawn under it; or an empty composition, made at this one's size and frame rate and nested), a media id (a video or a picture fitted in the frame and centred, or a sound; a video or sound plays its whole file, a picture lasts 3 s) or a composition to nest (its own length). They start at start (seconds): layout after (default) puts each where the one before ends, stack all at start. A kind lasts to end, default 3 s. Track compositions: on track (default the top track); one that lands on another goes up to the nearest track free over its time, onto a new track on top when none is, covering nothing. Layer compositions: just above row (an element id; default on top), each above the one before. base: the version it was worked out on. Answers each new element's window (and the compositions made, the tracks added).",
    mutates: true,
    run: editTsx(tsxAddElements),
  }),
];
