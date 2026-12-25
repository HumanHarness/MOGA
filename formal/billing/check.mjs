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
// a subscription's change of plan or seats, cut off between the space and D1 (hub/billing-sold.ts)
const change = {
  Change: 'pass',
  // before: a repeat of an applied change left D1 as it was
  Once: 'Same violated',
  // before: a person's renewal took the plan from D1's row
  Row: 'Kept violated',
  // before: a change that reached the space after a renewal was stale, and what was paid for was lost
  Late: 'Same violated',
  // a repeat writes what its own checkout bought, over a newer change
  Own: 'Same violated',
  // written without reading the space again: of two at once, the older may write last
  Blind: 'Same violated',
};
if (process.env.ONLY === 'Change') check(here, 'Change', change);
// what an organization answers to something new, in every state (hub/plans.ts closedSpace, hub/projects.ts)
const closed = {
  Closed: 'pass',
  // before: a project whose bytes the organization holds already was moved into a suspended one
  ClosedLate: 'KeptWhileOpen violated',
  // before: a refusal by the 0 quota of a suspended organization said its space was full
  ClosedFull: 'SaysWhy violated',
};
if (process.env.ONLY === 'Closed') check(here, 'Closed', closed);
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
        { module: 'Change', expect: change },
        { module: 'Closed', expect: closed },
        { module: 'Schedule', expect: schedule },
        { module: 'OrgRecovery', expect: { OrgRecovery: 'pass' } },
      ],
);
