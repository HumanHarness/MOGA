// Model-checks formal/e2ee/Locked.tla (a live-synced, end-to-end encrypted project's media file on a device whose key
// comes and goes: ops/live-sealed.ts) once per config and compares each result with EXPECT. See formal/tlc.mjs.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
/** What each config gives on the code as it is, and on the code before (#2050). */
const EXPECT = process.env.ONLY
  ? { [process.env.ONLY]: 'pass' }
  : {
      // the code: a copy without the key reads the file as it is on disk and fetches what the room changed
      Locked: 'pass',
      // before: a file never fetched counted as here, so a start with the key removed it from the room
      BeforeRemove: 'NoPhantomRemove violated',
      // before: a file the room changed counted as unchanged here, so a start with the key sent the stale bytes back
      BeforeStale: 'NoStaleSend violated',
      // before: writing over a file on its way left the fetch going, which then put its bytes over the person's
      BeforeEdit: 'NoLostEdit violated',
      // before: the room's whole project after a reconnect did not look at the disk first, so a write over a file on
      // its way still read as that fetch, and the other device's removal meanwhile removed the person's bytes
      BeforeLook: 'NoLostEdit violated',
    };
check(here, 'Locked', EXPECT);
