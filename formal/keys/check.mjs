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

check(here, 'Keyframes', EXPECT, [{ module: 'Ranges', expect: { Ranges: 'pass', WholeCurve: 'Kept violated', WholeUndo: 'Kept violated' } }]);
