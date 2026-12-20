// Model-checks formal/graph-held/GraphHeld.tla (one hand in the graph view: a box moved, a wire drawn, the view
// scrolled; studio/features/graph-view.tsx, graph-gesture.ts, graph-surface.tsx, held-graph.ts) with TLC, once per
// config, and compares each result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.

import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // the code: a box written once as it is let go and only when it moved, drawn where the hand put it until the write's
  // answer is back, a wire written only over an input that takes it, one gesture at a time as the table says
  GraphHeld: 'pass',
  // a box written at every move, as a drag goes
  WriteOnMove: 'OneWritePerRelease violated',
  // a box let go where it was writes its place anyway: a move another device made meanwhile is put back
  WriteUnmoved: 'NoSilentOverwrite violated',
  // the draft forgotten as the write is sent: the box jumps back to its old place until the answer comes
  DropEarly: 'NoJumpBack violated',
  // a wire let go over an input that does not take it is written anyway
  WriteRefused: 'RefusedLinkChangesNothing violated',
};

check(here, 'GraphHeld', EXPECT, [
  { module: 'Splice', expect: { Splice: 'pass', LateRelease: 'Paired violated', KeepPartial: 'Paired violated', Leak: 'Released violated' } },
]);
