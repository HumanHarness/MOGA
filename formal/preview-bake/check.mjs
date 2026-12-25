// Model-checks formal/preview-bake/PreviewBake.tla (the web preview's baked frames found again after a reload, an edit
// or an undo: runtime/engine-bake.ts) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs
// runs it.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // what is in storage is found again, and never shown for another picture
  PreviewBake: 'pass',
  // a frame's name holds the times of a reload, or the fonts added so far (#2899)
  SessionName: 'Found violated',
  // storage is looked at for seconds found slow in this session only (#2899)
  HeavyOnly: 'Found violated',
  // an edit leaves the names known before it
  KeepsKnown: 'Right violated',
  // a lookup or a write answered after an edit is taken for the film as it is now
  LateAnswer: 'Right violated',
};

check(here, 'PreviewBake', EXPECT);
