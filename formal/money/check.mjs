// Model-checks formal/money/Money.tla (what becomes of every payment for an organization) once per config and compares
// each result with what it should give. Apart from formal/billing, since the two together take longer than CI gives a
// runner. ONLY=<config> runs one. See formal/tlc.mjs.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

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
const only = process.env.ONLY;
check(fileURLToPath(new URL('.', import.meta.url)), 'Money', only ? { [only]: money[only] } : money);
