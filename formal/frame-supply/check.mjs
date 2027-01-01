// Model-checks formal/frame-supply with TLC, once per config, and compares each result with what the config is expected
// to give (formal/tlc.mjs runs it). docs/decisions/frame-supply.md is the design; test/frame-supply-monkey.test.ts walks
// the same actions at random.
// - FrameSupply.tla: one frame from its parts to the screen, the caches and an export, across edits. It stands for
//   studio/ext/moga-native/src/pages.rs, studio/ext/moga-native/src/stage.rs, engine/src/outside/handed.rs,
//   engine/src/outside/cache.rs, engine/src/frame_cache.rs, engine/src/frame_cache/disk.rs, runtime/engine-serve.ts,
//   runtime/engine-bake.ts, runtime/engine-stage.ts, runtime/app-fetch.ts, ops/engine-baked.ts and
//   web/src/serve-baked.ts.
// - Lending.tla: the device's memory account across processes. It stands for ops/memory-pool.ts, ops/memory-ledger.ts,
//   ops/proxy-jobs.ts and engine/src/memory/device.rs.
// - Quality.tla: one frame kept at a preview's resolutions and an export's. It stands for engine/src/outside/mod.rs
//   frame_name, engine/src/frame_cache/disk.rs name, engine/src/outside/handed.rs and studio/features/preview-quality.ts.
// - Broker.tla: the same account lent by one broker (docs/decisions/frame-supply.md#broker). It stands for
//   ops/broker/ (the book, the thread, the client) and ops/memory-pool.ts.
// - VideoMemory.tla: what one process keeps on the GPU under the figure the system gives it. It stands for
//   engine/src/memory/video.rs and the caches that fill to what it allows.
// - VideoShare.tla: one GPU's memory divided among the processes that draw on it. It stands for
//   engine/src/memory/video/share.rs.
// - GrantLanding.tla: when a grant goes back after the textures it covered. It stands for
//   engine/src/memory/device/admission.rs refresh and studio/ext/moga-native/src/stage.rs prepare.
// - DiskTotal.tla: every project's caches on a volume under one total. It stands for ops/cache-sweep.ts,
//   ops/disk-budget.ts and engine/src/disk_room.rs.
// - BakedFolder.tla: a film played again and again from a folder it may not fit in. It stands for ops/baked-folder.ts;
//   test/baked-folder.test.ts walks the same over the real folder.
// - DecodeTurns.tla: clips' decoders taking turns. It stands for engine/src/media/ahead.rs.
// TLC takes what the machine gives it; to hold it down, JAVA_TOOL_OPTIONS="-Xmx1g -XX:ActiveProcessorCount=2".
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

// fileURLToPath, so the folder is also right on Windows (a URL's pathname there starts /C:/)
const here = path.dirname(fileURLToPath(import.meta.url));

const FRAMES = {
  // the design
  FrameSupply: 'pass',
  // a page's answer matched by page and frame number alone (pages.rs today): an answer asked before an edit is taken
  // for the frame after it, shown as exact and kept
  UntaggedPage: 'ShownHonest or CacheSound violated',
  // an answer for another generation dropped without waking the view: the page is never asked for again
  DroppedQuietly: 'temporal',
  // a frame kept with its page late (engine-bake.ts today, which bakes what exactly() gives back)
  PartKept: 'CacheSound violated',
  // a bake kept against the frame asked for when it ends (engine-bake.ts after its PUT): an old frame under a new key
  KeyAtEnd: 'CacheSound violated',
  // a write counted on any answer that is not an error (a PUT carried as a GET finds the old file and is answered 200)
  AnyAnswer: 'AckIsReal violated',
  // a file read back without checking it: a damaged one is shown
  Unchecked: 'CacheSound or ShownHonest violated',
  // written in place and read unchecked: a process killed mid-write leaves half a frame that is then shown
  InPlace: 'CacheSound or ShownHonest violated',
  // an export taking what the preview kept: a frame of another generation, or one never drawn for an export
  PreviewFrame: 'ExportExact violated',
};

const LENDING = {
  // the design
  Lending: 'pass',
  // read, then take from one's own pool (memory-pool.ts without a broker): two processes that start together both take
  ReadThenTake: 'NoOverLend violated',
  // a job's first holding granted and not counted
  UnsaidFirst: 'Told or NoOverLend violated',
  // a dead process's file dropped by nobody (device.rs never drops another's; no Node process running)
  NoSweep: 'temporal',
  // work for later never gives back: a job a person asked for waits on it for good
  NoGiveBack: 'temporal',
  // a process announces again without reading: two jobs retreat and announce in turn, and neither is settled
  NoCourtesy: 'temporal',
};

const QUALITY = {
  // the design
  Quality: 'pass',
  // a frame's name without its quality (disk.rs name today has the size and nothing about who drew it): a preview at
  // one resolution finds another's, and an export a preview's
  Unkeyed: 'ShownSharp or ExportSharp violated',
  // a lower resolution standing in is called exact and kept as the sharp one
  StandInKept: 'ShownSharp or KeptSound violated',
  // an export reading whatever is kept for the frame
  BothWays: 'ExportSharp violated',
};

const BROKER = {
  // the design
  Broker: 'pass',
  // a broker started without the lock: two at once
  TwoBrokers: 'OneBroker violated',
  // a new broker lends before the clients said what they hold: the budget is lent twice
  LendUnheard: 'NoOverLend or BookCovers violated',
  // a grant from a broker that died, taken after connecting to the next one: held and never counted
  LateGrant: 'BookCovers or NoOverLend violated',
  // what was asked back is lent again before it is given
  LendBeforeGiven: 'BookCovers or NoOverLend violated',
  // a client with no broker takes all it needs, whatever the files say others hold
  AloneTakesAll: 'NoOverLend violated',
  // a dead client's holding returned by nobody: a job a person asked for waits for good
  NoHangup: 'temporal',
  // what a client held when it said hello is returned and never said back (client.ts as first written): the book
  // stays too high for as long as the process lives
  KeptOnBook: 'BookExact violated',
  // a grant on its way when its broker died, held without a look at the files: another took that room by them
  LoanUnchecked: 'WithinBudget violated',
};

const WINDOWS = {
  // the design
  Windows: 'pass',
  // the focused window may take the frame another shown window shows: that window goes black
  NoFloor: 'ShownKept violated',
  // the focus gives no right: a window that read ahead first keeps it, and the one being watched gets none
  EqualShare: 'temporal',
  // a window that is closed, or unloaded into the tray, keeps what it held
  KeepOnUnload: 'GoneHoldsNothing violated',
  // minimising throws away what was read, needed or not: coming back waits for it again
  ThrowOnMinimise: 'KeptUntilNeeded violated',
  // a minimised window goes on reading frames nobody sees
  ReadsMinimised: 'MinReadsNothing violated',
};

const VIDEO_MEMORY = {
  // the design
  VideoMemory: 'pass',
  // the whole frames' own limit is the lowest: it is filled, never passed, and a refusal below it still grows back
  KeptShare: 'pass',
  // what was let go and is still on the GPU taken for somebody else's: each look lets go of more than the figure asks
  FreedIsOthers: 'NoOvershoot violated',
  // taken for still there when it may be gone: the cache fills and empties for ever
  FreedIsHeld: 'temporal',
  // a refusal (out of memory) that changes nothing: the same texture is asked for again with the next frame
  RefusedAgain: 'Heeded violated',
  // what a refusal took is never given back: a moment short of memory leaves the preview with little for good
  NeverRegains: 'temporal',
};

const VIDEO_SHARE = {
  // the design: two that keep frames and one that only decodes
  VideoShare: 'pass',
  // two that keep frames, more steps, and one dies
  SharePlayer: 'pass',
  // one that keeps frames and one that only decodes, more steps, and one dies
  ShareExport: 'pass',
  // the limit goes down and up
  LimitMoves: 'pass',
  // a decoder takes its room by what it read, and says so afterwards: two take the same
  TakenUnsaid: 'Within violated',
  // more is kept in the same look that says it, while another has not let go of its own
  KeptAtOnce: 'Within violated',
  // what was let go is no longer said, while the GPU is still at it
  LandingUnsaid: 'Within violated',
  // what is kept for later stays whatever others need: a decoder waits for good
  KeepsAll: 'temporal',
  // who came first keeps all there is: one started later gets nothing
  FirstHasAll: 'temporal',
  // a dead process's entry is dropped by nobody
  DeadKept: 'temporal',
  // a decoder that cannot fit is not told
  WaitsForGood: 'temporal',
};

const GRANT_LANDING = {
  // the design
  GrantLanding: 'pass',
  // a grant given back a refresh after its bytes went, whether the GPU had finished with them or not
  ByTheClock: 'OutOfUse violated',
  // what went told from the difference in what is held: one let go for another is not seen
  ByDifference: 'OutOfUse violated',
};

const BAKED_FOLDER = {
  // the design, with a film longer than the folder and with one that fits
  BakedFolder: 'pass',
  BakedFolderFits: 'pass',
  // the frame used longest ago always makes room: it is the next to play, and no play finds any (before #3242)
  UsedLongestAgo: 'UseSpared violated',
  // what an edit left behind counts as in use too: the film as it stands now is not kept until that has rested
  OldEditStays: 'FoundAgain violated',
};

const DISK_TOTAL = {
  // the design
  DiskTotal: 'pass',
  // a write that does not look at the room left takes the last of the volume
  BlindWrite: 'RoomLeft violated',
  // each project sweeps its own caches alone (disk-budget.ts before #2380): all of them together stay past the total
  OwnOnly: 'temporal',
  // a file chosen, read by a person meanwhile, and let go all the same
  OldLook: 'UseSpared violated',
  // the lock of a process that ended mid-sweep is never taken over: nothing is swept again
  DeadLock: 'temporal',
  // no lock: two sweeps each let go of all that is over
  TwoSweeps: 'OneSweep violated',
  // a sweep only where the room to be left is taken, which no write of ours does: the volume full of old files, every
  // new one is refused for good
  WaitsForFloor: 'temporal',
};

const TURNS = {
  // the design
  DecodeTurns: 'pass',
  // the same with a turn to spare: what is held back is only a second coming cut's on the engine
  SpareTurns: 'pass',
  // a decoder waits with what its clip needed when the wait began: one the playhead jumped to since stays behind every
  // clip on screen, and one that is closed waits for a turn before it ends
  FixedTurn: 'temporal',
  // the decoder moves its own wait once it runs again: a turn coming free before then goes by what was wanted before
  LateRank: 'SoonestFirst violated',
  // coming cuts take every spare turn: a frame for the screen waits behind each of them on the video engine (#1542)
  ComingTogether: 'OneAhead violated',
  // the engine's turn goes to any coming cut: one that needs a long read from its key frame starts it behind the cuts
  // after it, and comes late (#1542)
  AnyCut: 'SoonestCut violated',
  // a clip waits for the turn again only once it has handed its frame over: a later cut's clip has taken it (#1542)
  LostPlace: 'ReadThrough violated',
};

check(here, 'FrameSupply', FRAMES, [
  { module: 'Lending', expect: LENDING },
  { module: 'Quality', expect: QUALITY },
  { module: 'Broker', expect: BROKER },
  { module: 'Windows', expect: WINDOWS },
  { module: 'VideoMemory', expect: VIDEO_MEMORY },
  { module: 'VideoShare', expect: VIDEO_SHARE },
  { module: 'GrantLanding', expect: GRANT_LANDING },
  { module: 'DiskTotal', expect: DISK_TOTAL },
  { module: 'BakedFolder', expect: BAKED_FOLDER },
  { module: 'DecodeTurns', expect: TURNS },
]);
