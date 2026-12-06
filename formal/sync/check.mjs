// Model-checks formal/sync/Room.tla (live sync's room and its copies) with TLC, once per config, and compares each
// result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

/** What each config gives on the code as it is at the sync commit (see .agents/skills/verify-live-sync). */
const EXPECT = {
  // the code: the room answers one message at a time (RoomCore.receive, Room.webSocketMessage); three copies, any
  // order of edits, sends, answers, a dropped socket and its hello: every copy ends agreeing with the room
  Room: 'pass',
  // before: a change with media took its revision after awaiting bytes(), and a later change could go first
  Before: 'Agree violated',
};

check(here, 'Room', EXPECT);
