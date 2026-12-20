// Model-checks formal/tsx-open/TsxOpen.tla (a composition in TSX open in a tab: studio/features/tsx-phase.ts, its
// reads and its edits of a layer's nodes, docs/decisions/nodes.md TB7) with TLC, once per config, and compares each
// result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // one request in flight at a time, a read asked for meanwhile owed, a change heard before the last read sent not
  // read again: the tab ends on the file, no edit is dropped, the revision follows the text
  TsxOpen: 'pass',
  // a read sent at once, whatever is in flight: answered after a write, it puts the file from before it back
  NoOneFlight: 'Fresh violated',
  // a change heard passed over whenever a read is in flight: one served before the change leaves the tab on the old file
  SkipInFlight: 'Fresh violated',
};

check(here, 'TsxOpen', EXPECT);
