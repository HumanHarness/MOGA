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
// what becomes of every payment, over all that can cross it (hub/org-pay.ts, hub/space.ts, hub/billing-pay.ts cancelOrg)
const money = {
  Money: 'pass',
  // in the end everything paid is given, looked at or lost to an outage; a stopped organization can be paid for again
  MoneySettles: 'pass',
  MoneyBack: 'pass',
  // before: a payment lost to an outage left nothing to see
  MoneyLost: 'Traced violated',
  // known not to hold yet: two checkouts opened before either was paid can both go on charging
  MoneyBeside: 'Single violated',
  // before: a payment that did not apply was stale, and nobody heard of it
  MoneyDrop: 'Paid violated',
  // only the delivery that held it told D1
  MoneyTold: 'Told violated',
  // before: a later payment settled a review by itself
  MoneyReset: 'Told violated',
  // before: a payment told again under another id counted again
  MoneyTwice: 'Once violated',
  // everything that does not apply is looked at, repeats of what was given too
  MoneyNoisy: 'Quiet violated',
  // before: MOGA gave a plan over a subscription that may still charge
  MoneyGive: 'Alone violated',
  // before: an older Hub's checkout for a stopped organization opened nothing
  MoneyOlder: 'Opens violated',
  // the end of an order known only to D1: a delivery cut off before it brings the order back
  MoneyEnded: 'Ends violated',
  // before: looking at an unpaid organization deleted it, whatever was on its way
  MoneyUnpaid: 'Safe violated',
  // before: a payment that opened it while its owner deleted it was lost with it
  MoneyGoing: 'Clear violated',
  // before: a second subscription went on charging for an organization that is gone
  MoneyStray: 'Clear violated',
  // before: with no payments set up it was deleted, and its subscription went on charging
  MoneyUnset: 'Clear violated',
  // before: a failed charge told once the organization stopped was kept as a canceled subscription
  MoneyLapsed: 'Sold violated',
  // before: a stopped organization was sold again while its old subscription may still charge
  MoneySold: 'Sold violated',
  // a charge that failed, the end of its order and another one, in the days of grace
  MoneyGrace: 'pass',
  // the order a change of seats opened, with its own charges and end, beside the one it replaced
  MoneySwap: 'pass',
  // given days of grace after its order ended, and a new order paid for in them was held for a person
  MoneyAgain: 'Opens violated',
  // before: a change of seats opened an order of its own, the end of the one before it came first and stopped the
  // organization, and the paid change was held for a person
  MoneyAnew: 'Opens violated',
  // that refused, with no way to find out the old one is over
  MoneyStuck: 'temporal violated',
};
if (process.env.ONLY === 'Money') check(here, 'Money', money);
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
        { module: 'Money', expect: money },
        { module: 'Schedule', expect: schedule },
        { module: 'OrgRecovery', expect: { OrgRecovery: 'pass' } },
      ],
);
