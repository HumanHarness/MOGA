// Model-checks formal/lists/Lists.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#project-lists is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: the room before the list, the room's alarm carrying a deletion on; cut off anywhere, the limit holds,
  // the list shows only projects their rooms hold, and a deletion begun ends
  Lists: 'pass',
  // listed before its room holds it: cut off between, the list shows a project that never opens
  ListFirst: 'NoOrphan violated',
  // no alarm: a deletion cut off half way never ends (Ends: its row stays hidden, its bytes counted)
  NoAlarm: 'temporal violated',
};

check(here, 'Lists', EXPECT);
