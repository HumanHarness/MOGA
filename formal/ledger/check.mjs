// Model-checks formal/ledger/Ledger.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#chunk-ledger is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: count-ups need the bytes, uploads claim first, publishes touch, a split copies rows whole and the
  // parent answers for a row it still has
  Ledger: 'pass',
  // a count-up taken whatever the row: a save counts a chunk the sweep is deleting
  NoNeed: 'Safe violated',
  // bytes first, then the row: an upload lands between the sweep's delete and its drop, and its bytes go
  NoClaim: 'Safe violated',
  // a publish only lists its chunks: the sweep read package_chunks before the listing and deletes them
  NoTouch: 'Safe violated',
  // a split adds a row to the child's: copied again after a cut-off, the count doubles
  AddAdopt: 'Counted violated',
  // the child answers first: a count taken there is overwritten when the parent copies its row again
  ChildFirst: 'Counted violated',
  // a split cut off after copying a row leaves a stale copy in the child; the parent sweeping its own row alone leaves
  // that copy answering that the bytes are there, and a save counts them
  NoDropCopy: 'Safe violated',
};

check(here, 'Ledger', EXPECT);
