// Model-checks formal/access/Access.tla (who may edit a live-synced project: hub/room.ts, hub/plans.ts) with TLC, once
// per config, and compares each result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the code, honest clients (each says its own device, or none): three devices, a limit of up to two, the plan changed
  // twice (paid, upgraded, downgraded, unpaid), sockets that join, leave and go silent: never more devices write at once
  // than the plan allows (WithinPlan), nothing a reader sends has an effect (ReaderNoEffect), and a device the plan has
  // room for ends up editing (PaidEdits)
  Access: 'pass',
  // a changed client that says another device's id edits beside it: the room takes a device's word for which it is
  Spoof: 'WithinPlan violated',
  // the same, against a room that knows each device from a signed token
  Signed: 'pass',
  // hellos that name no device counted as one device: any number of them edit at once
  AnonOne: 'WithinPlan violated',
  // a reader's messages dropped by a list of the ones that edit (change, ask): its stop, turn or done goes through
  Denylist: 'ReaderNoEffect violated',
  // the plan read at hello only: a downgrade leaves every device editing
  NoRecheck: 'WithinPlan violated',
  // a reader never made an editor while it stays on: after a device leaves, or the plan is paid, it still only views
  NoPromote: 'temporal violated',
};

check(here, 'Access', EXPECT);
