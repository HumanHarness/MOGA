// Signs this shell in to the production Hub as one of MOGA's test accounts (docs/agents/test-accounts.md), from its
// session token in the environment (MOGA_TEST_<PLAN>_TOKEN, made by scripts/test-accounts.sh), in a MOGA home of its
// own so your own sign-in is left alone:
//   eval "$(node scripts/test-account.ts free)"      then any `moga hub_*` or cloud operation goes as test-free
// Prints the exports; the token itself is never printed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLANS = ['free', 'plus', 'pro', 'studio'] as const;
const plan = (process.argv[2] ?? '').toLowerCase();
if (!PLANS.includes(plan as (typeof PLANS)[number])) {
  console.error(`usage: eval "$(node scripts/test-account.ts <${PLANS.join('|')}>)"`);
  process.exit(2);
}
const name = `MOGA_TEST_${plan.toUpperCase()}_TOKEN`;
const token = process.env[name];
// a Hub session token is mh_<user id>.<secret> (hub/who.ts SESSION)
const user = /^mh_(user_[A-Za-z0-9]+)\./.exec(token ?? '')?.[1];
if (!token || !user) {
  console.error(`${name} is not set (or not a Hub session token): run scripts/test-accounts.sh, or ask for it to be added to this environment`);
  process.exit(1);
}
const hub = 'https://hub.trymoga.app';
const home = path.join(os.tmpdir(), `moga-test-${plan}`);
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(
  path.join(home, 'hub.json'),
  JSON.stringify({ hub, token, user: { id: user, name: `Test ${plan}`, email: `test-${plan}@trymoga.app` } }, null, 2),
  { mode: 0o600 },
);
console.log(`export MOGA_HOME='${home}' MOGA_HUB_URL='${hub}'`);
