// Model-checks the media quota and the projects sharing it with TLC, once per config, and compares each result with what the config
// is expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/sync.md#media-quota is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: reserve before sending, tell the room when refused, keep a reserved upload's chunks from the sweep,
  // drop a copy only while the cloud has it whole, export only from the original; and once there is room, F arrives
  MediaQuota: 'pass',
  // the code before the design: a 2-unit file goes up into 1 unit of room (chunks count only once linked), the sweep
  // can take a slow upload's first chunk before the room links it, and a refusal is told to nobody
  Before: 'WithinQuota or NoDangling or NoSilentHalfSync violated',
  // reserving alone keeps the space within its quota
  NoReserve: 'WithinQuota violated',
  // telling the room is what makes a half-synced file a state every copy names
  Silent: 'NoSilentHalfSync violated',
  // a reservation that lapsed (A away a day) lets the sweep take chunks; without the guard a live upload's go too
  NoSweepGuard: 'NoDangling violated',
  // dropping a copy the cloud does not have whole loses the file
  NoEvictGuard: 'NothingLost violated',
  // a proxy is for looking only
  ProxyExport: 'NeverExportProxy violated',
};

check(here, 'MediaQuota', EXPECT, [
  {
    module: 'MediaProjects',
    expect: {
      MediaProjects: 'pass',
      StaleQuota: 'WithinQuota violated', // two projects both take the last slot
      DropShared: 'Readable violated', // deleting A lets the sweep remove B's file
    },
  },
]);
