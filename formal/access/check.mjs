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
    // #2052: one person's organizations read from WorkOS page by page, two reads at once, WorkOS changing and down
    // between pages, the Hub removing and changing roles: the record is wrong only while WorkOS's event is owed, and
    // never after the Hub's own change (Consistent); no membership the Hub ended is back on a roster (RosterHonest)
    module: 'Roster',
    expect: {
      Roster: 'pass',
      // the first hundred only: an organization on a later page is lost
      FirstPage: 'Consistent violated',
      // the read that ends last kept: an older read brings back a membership WorkOS ended
      LastWriter: 'Consistent violated',
      // the Hub's change refusing every older read whole: what that read learned of the others is lost
      WholeSeq: 'Consistent violated',
      // a read that failed on its second page keeps the first
      PartialWrite: 'Consistent violated',
      // a lowered role waiting on WorkOS's next read: while WorkOS is down the person keeps the old one
      RoleRead: 'Consistent violated',
      // a read that listed a membership before the Hub ended it puts the person back on the roster
      Resurrect: 'RosterHonest violated',
      // removing ends only the membership the roster remembers: one renewed at WorkOS stays
      OldMembership: 'Consistent violated',
      // a renewed membership keeps the role the roster had for the old one
      KeepRole: 'Consistent violated',
      // a role change writing the record whatever it has, and a read keeping it: a membership WorkOS ended comes back
      RoleBack: 'Consistent violated',
      // an older membership a slow read listed put back on a roster that has a newer one
      OldRead: 'Consistent violated',
      // a read that listed none dropping an organization the Hub changed: an older read listed it later, and it is lost
      DropUnlisted: 'Consistent violated',
      // staff clearing a membership WorkOS refused to end, forgetting it was removed: a read puts the person back
      ClearForgets: 'RosterHonest violated',
      // inviting the person again taking back only the row to end: the membership stays removed, they never rejoin
      SettleRowOnly: 'Consistent violated',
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
