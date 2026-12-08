// Model-checks formal/share/Share.tla (a public link kept in its project's room: its secret, take-downs, the owner's
// plan, opens counted per visitor and viewers following the room) once per config and compares each result with EXPECT.
// See formal/tlc.mjs.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
/** What each config gives on the code as it is (hub/room-share.ts, hub/shares.ts, Room.toViewer in hub/room.ts). */
const EXPECT = process.env.ONLY
  ? { [process.env.ONLY]: 'pass' }
  : {
      // the code: a new secret on reset and on sharing again, open counted in one turn, followers checked each minute
      Share: 'pass',
      // a reset that keeps the secret, or sharing again with the old one: a link its owner ended opens again
      NoRotate: 'NoDeadOpen violated',
      // an open that reads, awaits, then writes: one visitor opening twice at once is counted twice
      NoGate: 'CountedOnce violated',
      // followers never checked again: a stopped link keeps showing every change
      NoRecheck: 'NoLateChange violated',
    };
check(here, 'Share', EXPECT);
