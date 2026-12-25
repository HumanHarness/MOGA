import { check } from '../tlc.mjs';

check(
  import.meta.dirname,
  'PageTextures',
  {
    PageTextures: 'pass',
    Retained: 'Released violated',
    Early: 'OncePerTarget violated',
  },
  [
    { module: 'BrowserStart', expect: { BrowserStart: 'pass', EagerBrowser: 'OnDemand violated', RetryBrowser: 'OnDemand violated' } },
    { module: 'PageEdit', expect: { PageEdit: 'pass', KeptOpen: 'Current violated', NamedBefore: 'Kept violated', OpenAfter: 'Current violated' } },
    { module: 'PageIdle', expect: { PageIdle: 'pass', Busy: 'BusyProtected violated', Stale: 'BusyProtected violated', Never: 'temporal violated' } },
    { module: 'PageWarm', expect: { PageWarm: 'pass', NeverAsked: 'EditReady violated', AskedLate: 'EditReady violated' } },
    { module: 'PageShown', expect: { PageShown: 'pass', Cleared: 'NeverBlank violated', OldTaken: 'Right violated' } },
    { module: 'PageDrain', expect: { PageDrain: 'pass', DropPending: 'Drained violated' } },
    { module: 'ExactDraw', expect: { ExactDraw: 'pass', Deferred: 'WholeFrames violated' } },
    { module: 'Sequence', expect: { Sequence: 'pass', WrongEpoch: 'Exact violated', OnePage: 'Exact violated' } },
    { module: 'Apart', expect: { Apart: 'pass', Together: 'OnTime violated' } },
    {
      module: 'Steps',
      expect: {
        Steps: 'pass',
        StepsOne: 'OnTime violated',
        StepsAll: 'Moves violated',
        StepsAgain: 'Forward violated',
        StepsLate: 'Exact violated',
        StepsDeaf: 'Stops violated',
      },
    },
    { module: 'LateHash', expect: { LateHash: 'pass', Trusted: 'NamedRight violated', Forgotten: 'temporal violated' } },
    { module: 'PageTargets', expect: { PageTargets: 'pass', MarkerOnly: 'RightPicture violated' } },
  ],
);
