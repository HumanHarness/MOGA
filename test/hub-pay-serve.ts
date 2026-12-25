// A Hub on this computer that takes payments, with stand-ins for WorkOS and Waffo (test/hub-pay.ts), for driving the
// Studio, the CLI or an agent through a failed charge: nothing here reaches a real payment.
//   node test/hub-pay-serve.ts <MOGA_HOME to sign in> [control port]     prints the Hub's address (MOGA_HUB_URL) and the control's
// The person signed in owns one organization, stopped because its charge failed. POST <control>/<step> does what Waffo
// would: over (the old subscription ends, and MOGA is told), lost (it ends, and MOGA is not told), recover (the new card
// is charged), paid (the checkout opened last is paid), down and up (Waffo answers nothing, then again), again (the
// organization stops once more), lapsed (its charge failed yesterday, and the subscription ended today), held (as if never opened, its first payment here and not applied) and opened (it is).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { orgAsk } from '../hub/space.ts';
import { env, inMonths, owner, standing, tokenOf, url } from './hub-pay.ts';

const dir = process.argv[2];
if (!dir) throw new Error('give the MOGA_HOME to sign in');
const NAME = 'Acme';
const o = await owner(NAME);
let order = 'one';
let checkout = o.first;
let at = 0;
let months = 1;
const news = (type: string, until: number | null = null) => o.send(type, order, checkout, ++at - 1000, until);
const stop = async () => {
  await news('subscription.past_due');
  await o.sub({ periodEnd: inMonths(-1) });
  standing.orders.set(`${NAME}_${order}`, 'past_due');
};
await news('subscription.activated', months);
await stop();
fs.mkdirSync(dir, { recursive: true });
const id = `user_${NAME}`;
fs.writeFileSync(path.join(dir, 'hub.json'), JSON.stringify({ hub: url, token: tokenOf(id), user: { id, name: NAME } }));

let was: Awaited<ReturnType<typeof o.org>> | null = null;
const checkoutIs = (status: string) => env.DB.prepare('UPDATE billing_test_checkouts SET status = ? WHERE external_id = ?').bind(status, checkout).run();

const does: Record<string, (() => unknown) | undefined> = {
  over: () => (standing.orders.set(`${NAME}_${order}`, 'canceled'), news('subscription.canceled')),
  lost: () => void standing.orders.set(`${NAME}_${order}`, 'canceled'),
  recover: () => (standing.orders.set(`${NAME}_${order}`, 'active'), news('subscription.recovered', ++months)),
  paid: async () => {
    checkout = (await env.DB.prepare('SELECT external_id AS id FROM billing_test_checkouts ORDER BY created_at DESC, rowid DESC LIMIT 1').first<{
      id: string;
    }>())!.id;
    order = `order${++at}`;
    return news('subscription.activated', ++months);
  },
  down: () => void (standing.down = true),
  up: () => void (standing.down = false),
  again: stop,
  lapsed: async () => {
    await news('subscription.past_due');
    await o.sub({ periodEnd: new Date(Date.now() - 86_400_000).toISOString() });
    standing.orders.set(`${NAME}_${order}`, 'canceled');
    return news('subscription.canceled');
  },
  held: async () => {
    was = await o.org();
    await checkoutIs('pending');
    await orgAsk(env, o.id, { op: 'org', set: { state: 'pending', plan: null, sub: null } });
  },
  opened: async () => {
    await checkoutIs('active');
    await orgAsk(env, o.id, { op: 'org', set: was! });
  },
};
const control = http.createServer(async (req, res) => {
  const step = does[(req.url ?? '').slice(1)];
  const answer = step ? { outcome: (await step()) ?? 'done' } : { error: `one of ${Object.keys(does).join(', ')}` };
  res.writeHead(step ? 200 : 404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(JSON.stringify(answer));
});
control.listen(Number(process.argv[3] ?? 0), '127.0.0.1', () =>
  console.log(JSON.stringify({ hub: url, control: `http://127.0.0.1:${(control.address() as { port: number }).port}`, org: o.id })),
);
