// Model-checks formal/keys/Keyframes.tla (an element's keyframes edited on several copies at once under live sync) with
// TLC, once per config, and compares each result with what the config is expected to give; formal/tlc.mjs runs it.
import { deletion } from './check-delete.mjs';
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

/** What each config gives on the code (see .agents/skills/verify-live-sync, Keyframes). */
const EXPECT = {
  // the code: every copy says an element's keyframes per prop (`@<prop>`); edits and undos of different values on three
  // copies at once: every copy agrees with the room (Agree), and no value's keyframes are put back by another value's
  // edit or undo (Kept)
  Keys: 'pass',
  // before: `anim` went as one value, and the later of two edits to different values put the other back
  Before: 'Kept violated',
  // a copy from before beside new ones: it says and hears the whole array (the room translates), and all still agree
  Mixed: 'pass',
};

/** #2044: two offline batches of stretches of one curve (Interleaved.tla). */
const INTERLEAVED = {
  // the code: each batch is a list of stretches (core/keyframe-merge.ts windows) and the room keeps every value it
  // replaces in its storage (hub/room-kept.ts): every rule holds, with restarts
  InterleavedCode: 'pass',
  // the code: with both batches on their way before either hears the other, the room still says and keeps what it replaced
  InterleavedTold: 'pass',
  // before #2044: one window per batch, so A {1, 3} and B {2, 4} cannot merge; the later replaces the whole value
  InterleavedBefore: 'Kept violated',
  // before #2044: in flight nobody kept the replaced value
  InterleavedBeforeTold: 'NoSilentLoss violated',
  // guard off: stretches merged but nothing kept, so stretches changed by both vanish
  InterleavedCells: 'NoSilentLoss violated',
  // guard off: a kept version, but the one-window rule still refuses interleaved batches
  InterleavedHullKeep: 'Kept violated',
  // guard off: the kept version only in the copies' memory: a restart loses it
  InterleavedMemory: 'NoSilentLoss violated',
  // times in frames and in seconds compared as bare numbers: stretches that meet are merged, and nothing is kept
  InterleavedUnread: 'NoSilentLoss violated',
  // guard off: no range merge at all
  InterleavedOff: 'Kept violated',
  // the code lets a kept version go past 50, 1 MiB or 30 days and tells nobody: a bound, not a told loss
  InterleavedEvict: 'NoSilentLoss violated',
};

check(here, 'Keyframes', EXPECT, [
  { module: 'DeleteKeys', expect: deletion },
  { module: 'Ranges', expect: { Ranges: 'pass', WholeCurve: 'Kept violated', WholeUndo: 'Kept violated' } },
  { module: 'Interleaved', expect: INTERLEAVED },
]);
