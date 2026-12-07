// Model-checks formal/presence/Presence.tla (who is on a project, ops/presence.ts) and Remote.tla (who is on it on the
// other devices of its live sync, ops/presence-live.ts) with TLC, once per config, and
// compares each result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the code: a live process beats more often than the server finds it silent, a call says when it answered, calls may
  // run side by side and the changes in flight are counted, the server's timeouts clear a stopped one: every move in
  // the table, a live one never shown away, one with a change in flight shown editing, editing always ends, a stopped
  // one always cleared
  Presence: 'pass',
  // the server finds a participant silent while it still runs (no heartbeat, or one slower than SILENT_MS)
  NoBeat: 'LiveShown violated',
  // a call's end is never said: a live agent stays editing after it answered
  NoAnswer: 'temporal violated',
  // calls side by side without counting the changes in flight: a read that starts, or a change that answers, while
  // another change still runs says looking
  Overlap: 'EditShown violated',
};

/** Remote.tla's configs. */
const REMOTE = {
  // the code: a (re)joining copy's list is fresh and answered, the room drops a closed copy's list unless it is back,
  // a reader is shown looking: once nothing is on its way each device shows who is on the other, a copy gone is cleared
  Remote: 'pass',
  // a copy joins with no one on it: its empty list is not answered, so it never shows who is on the others
  NoFresh: 'Agree violated',
  // a copy back on a new socket before its old one closed on the room: the late close takes its new list away
  NoGuard: 'Agree violated',
  // a reader's editing passed on as it is
  NoReaderLook: 'ReaderShown violated',
};

check(here, 'Presence', EXPECT, [{ module: 'Remote', expect: REMOTE }]);
