// Model-checks formal/frame-disk/FrameDisk.tla with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it. The model stands for engine/src/frame_cache.rs
// (show, draw, want, tend, clear), engine/src/frame_cache/disk.rs (keep, want, take_loaded, set_stamp) and
// studio/ext/moga-native/src/stage.rs (render); docs/decisions/media.md#frame-cache is the design.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const EXPECT = {
  // the design: every switch on
  FrameDisk: 'pass',
  // a frame read back not counted as written: shown, it is written over itself
  WriteReadBack: 'WrittenOnce violated',
  // a read asked under an older stamp taken in: the old picture shows for the new files
  OldStamp: 'HitIsCurrent violated',
  // a frame found missing never asked for again once written: it is drawn again after it leaves memory
  AskedOnce: 'ReadBack violated',
  // a frame the folder let go still counted as written: never written again
  NeverAgain: 'WrittenAgain violated',
  // nothing asked for while paused: a play starts on a frame drawn though the disk held it
  ColdPlay: 'ReadyToPlay violated',
  // KeepNames off breaks no rule here: the stage clears memory with each stamp, so every frame shown after an undo
  // is read back first and counted as written (MarkRead). It guards a host that keeps memory across stamps.
};

check(here, 'FrameDisk', EXPECT, [
  {
    module: 'PausedRead',
    expect: {
      PausedRead: 'pass',
      DropDenied: 'temporal violated',
      LostWake: 'temporal violated',
      // room came back between the refusal and the wait
      LateRegister: 'temporal violated',
      // the budget grew and nobody was told
      SilentGrowth: 'temporal violated',
      LatePaused: 'NoStale violated',
      // read, refused by the cache and read again, for as long as memory stays short
      ReadInVain: 'NotInVain violated',
    },
  },
  {
    module: 'DeferredWrite',
    expect: {
      DeferredWrite: 'pass',
      // drawn again every tick while memory stays short
      PolledWrite: 'Rests violated',
      SilentWriter: 'temporal violated',
      LateWait: 'temporal violated',
      // woken in vain too often, and never tried again
      GivenUpWrite: 'temporal violated',
    },
  },
  {
    module: 'FillAhead',
    expect: {
      FillAhead: 'pass',
      // a disk that cannot hold the film
      FillSmallDisk: 'pass',
      // the next frame takes the place of one the disk does not have yet
      FillEvictsUnwritten: 'NothingLost violated',
      // the disk lets the nearest frames go for the furthest, at every rest again
      FillBlind: 'NothingLost violated',
      // a frame gone to disk is drawn again
      FillDrawsAgain: 'temporal violated',
    },
  },
  {
    module: 'OneName',
    expect: {
      OneName: 'pass',
      // a frame drawn paused written under its content: its damaged file stays, and is never read
      TwoNames: 'temporal violated',
      // a frame drawn before its page came kept as if it were whole
      KeepsPageless: 'OnlyWhole violated',
      // no filling at rest: a frame damaged and played without its page stays damaged
      NoFill: 'temporal violated',
    },
  },
  { module: 'FrameWindow', expect: { FrameWindow: 'pass', FrozenWindow: 'Current violated', StaleUpload: 'Current violated', LostGrant: 'Bounded violated' } },
  {
    module: 'FileVersions',
    expect: {
      FileVersions: 'pass',
      // one stamp for every file: a file replaced lets go of the frames that do not show it
      OneStamp: 'KeepsOthers violated',
      // the new versions taken before the session that opens the new files: the old picture is kept under them
      StampFirst: 'KeptIsNamed violated',
      // a late answer takes a file's new version with nothing opened again: the old picture stays, and is kept as new
      LateTakes: 'KeptIsNamed violated',
    },
  },
  {
    module: 'ReadFrom',
    expect: {
      ReadFrom: 'pass',
      // the original's frames and the proxy's under one name: the film opened again shows the other picture
      SameName: 'FoundIsTold violated',
      // kept though a clip was read from another file than told: the wrong picture under that name
      KeepsHalfMoved: 'FoundIsTold violated',
      // the film's clips told once and never again: nothing is kept after they moved
      ToldOnce: 'temporal violated',
    },
  },
  {
    module: 'StillView',
    expect: {
      StillView: 'pass',
      // the picture drawn again for every frame filled ahead
      DrawnAgain: 'Stands violated',
      // a view folded away and unfolded keeps the picture it no longer shows
      KeepsCleared: 'ShowsDue violated',
      // kept whatever is due now
      KeepsOld: 'ShowsDue violated',
    },
  },
  { module: 'FrameWrite', expect: { FrameWrite: 'pass', EarlyPoll: 'CallbackObserved violated', FalseAck: 'Retryable violated' } },
  {
    module: 'ViewRemoval',
    expect: {
      ViewRemoval: 'pass',
      OverlapViews: 'NoOverlap violated',
      DiscardWrite: 'Accounted violated',
      JoinOnRemove: 'SiblingFree violated',
      DetachOnExit: 'ExitDrained violated',
    },
  },
]);
