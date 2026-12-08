// Signs this shell in as one of MOGA's test accounts (docs/agents/test-accounts.md), from its session token in the
// environment (made by scripts/test-accounts.sh), in a MOGA home of its own so your own sign-in is left alone:
//   eval "$(node scripts/test-account.ts free)"        the production Hub, MOGA_TEST_FREE_TOKEN
//   eval "$(node scripts/test-account.ts free --uat)"  UAT, MOGA_UAT_TEST_FREE_TOKEN
// then any `moga hub_*` or cloud operation goes as test-free.
// Prints the exports; the token itself is never printed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLANS = ['free', 'plus', 'pro', 'studio'] as const;
const uat = process.argv.includes('--uat');
const plan = (process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '').toLowerCase();
if (!PLANS.includes(plan as (typeof PLANS)[number])) {
  console.error(`usage: eval "$(node scripts/test-account.ts <${PLANS.join('|')}> [--uat])"`);
  process.exit(2);
}
const name = `${uat ? 'MOGA_UAT_TEST' : 'MOGA_TEST'}_${plan.toUpperCase()}_TOKEN`;
const token = process.env[name];
// a Hub session token is mh_<user id>.<secret> (hub/who.ts SESSION)
const user = /^mh_(user_[A-Za-z0-9]+)\./.exec(token ?? '')?.[1];
if (!token || !user) {
  console.error(`${name} is not set (or not a Hub session token): run scripts/test-accounts.sh, or ask for it to be added to this environment`);
  process.exit(1);
}
const hub = uat ? 'https://uat-hub.trymoga.app' : 'https://hub.trymoga.app';
// The token must be the test account itself, never a person's own session (a browser already signed in as someone
// confirms the sign-in as them): anything done with it would be done as them.
const email = `test-${plan}@trymoga.app`;
const me = (await fetch(`${hub}/v1/me`, { headers: { authorization: `Bearer ${token}` } })
  .then((r) => (r.ok ? r.json() : null))
  .catch(() => null)) as { email?: string; staff?: boolean } | null;
if (me?.email?.toLowerCase() !== email || me.staff) {
  console.error(`${name} is not ${email}'s session${me?.email ? ` (it signs in someone else)` : ''}: run scripts/test-accounts.sh again`);
  process.exit(1);
}
const home = path.join(os.tmpdir(), `moga-${uat ? 'uat-' : ''}test-${plan}`);
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(
  path.join(home, 'hub.json'),
  JSON.stringify({ hub, token, user: { id: user, name: `Test ${plan}`, email: `test-${plan}@trymoga.app` } }, null, 2),
  { mode: 0o600 },
);
console.log(`export MOGA_HOME='${home}' MOGA_HUB_URL='${hub}'`);
