// Model-checks formal/keys/Keyframes.tla (an element's keyframes edited on several copies at once under live sync) with
// TLC, once per config, and compares each result with what the config is expected to give; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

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

/** #2044: two offline batches of stretches of one curve (Interleaved.tla). Fix is the proposed change, not yet the code. */
const INTERLEAVED = {
  // the code: A {1, 3} and B {2, 4} cannot be merged by one window per batch; the later batch replaces the whole value
  InterleavedCode: 'Kept violated',
  // the code: both batches on their way before either hears the other, so nobody keeps the replaced value
  InterleavedTold: 'NoSilentLoss violated',
  // per-stretch merge alone: stretches changed by both still vanish without a kept version
  InterleavedCells: 'NoSilentLoss violated',
  // the room keeps a conflict version, but the window rule still refuses interleaved batches
  InterleavedHullKeep: 'Kept violated',
  // per-stretch merge, and the room keeps every replaced value durably: every rule holds
  InterleavedFix: 'pass',
  // the same, with the kept version only in the copies' memory: a restart loses it
  InterleavedMemory: 'NoSilentLoss violated',
  // guard off: no range merge at all
  InterleavedOff: 'Kept violated',
};

check(here, 'Keyframes', EXPECT, [
  { module: 'Ranges', expect: { Ranges: 'pass', WholeCurve: 'Kept violated', WholeUndo: 'Kept violated' } },
  { module: 'Interleaved', expect: INTERLEAVED },
]);
