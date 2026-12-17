// Model-checks formal/timeline-tracks/Tracks.tla (a track composition's clips moved, overwritten, inserted, rippled,
// cut and locked: docs/decisions/timeline.md §3 to §5, core/tsx-tracks.ts) with TLC, once per config, and compares each
// result with what the config is expected to give; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

check(here, 'Tracks', {
  // the code: every guard in place, I4 to I7 hold after every operation
  Tracks: 'pass',
  // an edit that would change a clip on a locked track is not refused: a ripple moves it
  NoLock: 'I7 violated',
  // a ripple and an insert move every track, not only those that sync: a sync={false} track moves
  NoSync: 'I6 violated',
  // an insert pushes only what starts after where it lands: the clip it lands inside now overlaps it
  NoCut: 'I5 violated',
  // a plain move is not refused onto a busy stretch
  NoOverlap: 'I5 violated',
  // a ripple delete closes its gap on a track that syncs past a clip that sits in that gap: nothing overlaps, but a clip
  // after the gap now plays before the one in it
  NoPass: 'I6 violated',
});
