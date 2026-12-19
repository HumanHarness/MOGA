// Model-checks formal/play-ledger/PlayLedger.tla with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it. The model stands for engine/src/memory.rs,
// engine/src/media/ahead.rs (reserve) and engine/src/frame_cache.rs (draw, give_way); docs/decisions/media.md#frame-cache
// is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: room set aside for each reader's first frame and the frames draws hold, frames past it asked for
  // beside every reader's aside, the cache giving way down to its limit at each draw
  PlayLedger: 'pass',
  // frames past the first asked for in room_for alone: a reader starting into a full ledger takes the readers past it
  NoAside: 'AheadWithin violated',
  // the cache evicting only stale frames: readers asking for room the cache holds leave it past the budget for good
  NoGiveWay: 'temporal',
};

check(here, 'PlayLedger', EXPECT);
