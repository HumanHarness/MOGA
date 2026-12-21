// Model-checks formal/billing/Billing.tla (an organization's lifecycle as its payments move it) once per config and
// compares each result with EXPECT. See formal/tlc.mjs.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
/** What each config gives on the code as it is (hub/org-life.ts, hub/space.ts applyOrgEvent, hub/orgs.ts remove). */
const EXPECT = process.env.ONLY
  ? { [process.env.ONLY]: 'pass' }
  : {
      // the code: made pending, opened by a paid order, every move checked against ORG, deleting lets everyone go
      Billing: 'pass',
      // before: any account made an organization, active and unpaid
      Before: 'NeverUnpaid violated',
      // an event applied whatever the table says: a late one brings a deleted organization back
      NoTable: 'Moves DeletedStays violated',
      // deleting it leaves its members in it
      NoTeardown: 'NobodyInDeleted violated',
    };
const schedule = { Schedule: 'pass', Arrival: 'Correct violated', Early: 'Correct violated', Overbook: 'Correct violated' };
if (process.env.ONLY === 'Schedule') check(here, 'Schedule', schedule);
const replay = {
  Replay: 'pass',
  ByEvent: 'Exact violated',
  OldPaid: 'Exact violated',
  Partial: 'Exact violated',
  Forget: 'Exact violated',
  Extend: 'Exact violated',
};
if (process.env.ONLY === 'Replay') check(here, 'Replay', replay);
if (process.env.ONLY === 'Periods' || process.env.ONLY === 'Gifts' || process.env.ONLY === 'OrgRecovery') check(here, process.env.ONLY, EXPECT);
check(
  here,
  'Billing',
  EXPECT,
  process.env.ONLY
    ? []
    : [
        { module: 'Gifts', expect: { Gifts: 'pass' } },
        { module: 'Periods', expect: { Periods: 'pass' } },
        { module: 'Replay', expect: replay },
        { module: 'Schedule', expect: schedule },
        { module: 'OrgRecovery', expect: { OrgRecovery: 'pass' } },
      ],
);
