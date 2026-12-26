// A track composition's tracks themselves (docs/decisions/timeline.md §5, §7.12): their switches and names, and adding,
// moving and deleting them. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxSetTrack, tsxAddTrack, tsxMoveTrack, tsxDeleteTrack, tsxCloseGaps, tsxInsertGap } from './tsx-tracks.ts';

export const TIMELINE_TRACK_OPERATIONS: Operation[] = [
  rpcOperation('set_track', {
    fr: 'FR1',
    description:
      "Set a track composition's track switches, as its track header does: off (nothing on it drawn or heard), solo (while any track is solo, only what is on the solo tracks is drawn and heard), muted (nothing on it heard), locked (the timeline operations refuse to change what is on it), sync (false: ripples and inserts leave it alone), a TSX track's volume (its fader, 1 as its clips have it), and one track's name. Renders and exports keep them as the preview shows them. A switch set to its default is taken out. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxSetTrack),
  }),
  rpcOperation('add_track', {
    fr: 'FR1',
    description:
      "Add an empty track to a track composition, at a place counted from the bottom (default: on top), as its track header's menu does. Tracks are numbered from the bottom, so those above it go up by one. base: the version it was worked out on.",
    mutates: true,
    run: editTsx(tsxAddTrack),
  }),
  rpcOperation('move_track', {
    fr: 'FR1',
    description:
      'Move a track of a track composition to another place, counted from the bottom, with everything on it: a higher track draws on top. base: the version it was worked out on.',
    mutates: true,
    run: editTsx(tsxMoveTrack),
  }),
  rpcOperation('delete_track', {
    fr: 'FR1',
    description:
      'Delete a track of a track composition and everything on it (the Studio asks first when it holds anything). Refuses a locked track and the last track. base: the version it was worked out on.',
    mutates: true,
    run: editTsx(tsxDeleteTrack),
  }),
  rpcOperation('close_gaps', {
    fr: 'FR1',
    description:
      "Close a gap on a track of a track composition, or every gap on it, as picking a gap on the timeline and pressing Delete does: what comes after the gap moves earlier by its length, on that track and every track that syncs (a ripple), in one change. A gap is a stretch from the composition's start or a clip's end to the next clip. Refused when the ripple would move something locked or run a clip into another (move that clip out of the gap, or turn off its track's sync). For a composition in TSX. base: the version it was worked out on. Answers the clips it moved.",
    mutates: true,
    run: editTsx(tsxCloseGaps),
  }),
  rpcOperation('insert_gap', {
    fr: 'FR1',
    description:
      'Open a gap in a track composition at a time, as Insert gap on the timeline does: on the track (the bottom one when none is named) and every track that syncs, what is at or after `at` moves later by `length`, a clip it falls inside cut there and its second part moved (a ripple), in one change. Tracks that do not sync stay. Refused when it would move something locked. For a composition in TSX. base: the version it was worked out on. Answers the clips it moved.',
    mutates: true,
    run: editTsx(tsxInsertGap),
  }),
];
