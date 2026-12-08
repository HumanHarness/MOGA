// Model-checks formal/carry/Carry.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#carry-over is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: a room takes its project in its turn, the record last; a space takes a person's data once
  Carry: 'pass',
  // the record first: a room cut off after it has a record without its list line or its link, and never takes them
  RecordFirst: 'Whole violated',
  // checked, then written outside the room's turn: a carry that read before the owner stopped the link turns it back on
  NoTurn: 'NoComeback violated',
  // taken at every ask while D1 still keeps it: a favorite let go comes back
  NoOnce: 'NoComeback violated',
};

check(here, 'Carry', EXPECT);
