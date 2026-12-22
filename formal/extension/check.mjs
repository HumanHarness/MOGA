// Model-checks formal/extension/Grant.tla (what an extension may still do while its access ends: ops/extension-access.ts,
// ops/extensions.ts, ops/registry/extensions.ts) with TLC; formal/tlc.mjs runs it.
import { check } from '../tlc.mjs';

check(
  import.meta.dirname,
  'Grant',
  {
    Grant: 'pass',
    // access asked for only when the call comes in: one that waited for the lock writes after it was taken away
    EntryOnly: 'DecidedByGrant violated',
    // disabling answers without waiting for the write it let through
    EarlyAnswer: 'NothingLate violated',
    // a lease held to "enabled" and not to the grant it was opened with: enabling again revives an old one
    Revive: 'DecidedByGrant violated',
  },
  [
    {
      module: 'Budget',
      expect: {
        Budget: 'pass',
        CpuOnly: 'ShortCall violated',
        WallOnly: 'OffCpu violated',
        Relaxed: 'OverBudget violated',
      },
    },
    // An open panel (ops/panel/host.ts) while the file, its code and its access change under the hand.
    {
      module: 'Panel',
      expect: {
        Panel: 'pass',
        // a gesture held to the file as some earlier one saw it, with nothing compared before the write
        Blind: 'NothingLost violated',
        // saved code takes over in the middle of a gesture
        Eager: 'OneHand violated',
        // a cancelled gesture leaves its value on the stage
        Shown: 'OnlyHeld violated',
      },
    },
  ],
);
