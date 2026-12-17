// Model-checks formal/access/Access.tla (who may edit a live-synced project: hub/room.ts, hub/plans.ts) with TLC, once
// per config, and compares each result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the code: the room counts each sign-in's session, fingerprint and network together, and a hello with a sign-in and
  // fingerprint editing from another network takes over; a cheat may copy a sign-in and say any fingerprint or device
  // id. Two devices, a limit of up to two, the plan changed twice (paid, upgraded, downgraded, unpaid), sockets that
  // join, leave and go silent: never more devices write at once than the plan allows (WithinPlan), nothing a reader
  // sends has an effect (ReaderNoEffect), and a device the plan has room for ends up editing (PaidEdits)
  Access: 'pass',
  // the gap left: a cheat's machines behind one network (a proxy), one sign-in copied and its fingerprint said
  Proxy: 'WithinPlan violated',
  // a room that counts sign-ins alone: one copied to another machine edits beside it
  SessionOnly: 'WithinPlan violated',
  // a room that takes the device a hello says: a changed client saying another device's id edits beside it
  Spoof: 'WithinPlan violated',
  // hellos that name no device counted as one device: any number of them edit at once
  AnonOne: 'WithinPlan violated',
  // a reader's messages dropped by a list of the ones that edit (change, ask): its stop, turn or done goes through
  Denylist: 'ReaderNoEffect violated',
  // the plan read at hello only: a downgrade leaves every device editing
  NoRecheck: 'WithinPlan violated',
  // a reader never made an editor while it stays on: after a device leaves, or the plan is paid, it still only views
  NoPromote: 'temporal violated',
};

check(here, 'Access', EXPECT, [
  {
    module: 'Membership',
    expect: {
      Membership: 'pass',
      KeepWriter: 'NoWrite violated',
      KeepListener: 'NoDelivery violated',
      LateNotice: 'KeepRejoined violated',
    },
  },
  {
    module: 'InFlight',
    expect: {
      InFlight: 'pass',
      EarlyCommit: 'NoLateCommit violated',
      KeepBytes: 'ReleaseMedia violated',
      CachedReply: 'NoStaleReply violated',
      UncheckedAsk: 'AuthorizedDispatch violated',
      AnonymousAsk: 'AuthorizedDispatch violated',
      BlindCancel: 'KeepRejoined violated',
      StaleQueue: 'ClearHome violated',
    },
  },
]);
