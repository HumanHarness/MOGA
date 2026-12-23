// Every payment the provider took is given or waits for a person, whatever order things happen in: random walks on the
// real Hub (test/hub-money.ts). MONEY_SEED=<first> MONEY_WALKS=<how many> MONEY_STEPS=<each> runs others, or longer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broken, shorten, steps, type Seen } from './hub-money.ts';

const env = (name: string, or: number) => Number(process.env[name] ?? or);
const [first, walks, length] = [env('MONEY_SEED', 2266), env('MONEY_WALKS', 60), env('MONEY_STEPS', 60)];

test(`payments, gifts, seat changes and lost deliveries in any order, seeds ${first} to ${first + walks - 1}`, async (t) => {
  // the Hub says so each time a write is cut off here
  t.mock.method(console, 'error', () => {});
  const seen: Seen = {};
  const found = new Map<string, string>();
  const often: Seen = {};
  for (let seed = first; seed < first + walks; seed++) {
    const list = steps(seed, length);
    const bad = await broken(list, seen);
    if (!bad) continue;
    often[bad.rule] = (often[bad.rule] ?? 0) + 1;
    if (found.has(bad.rule)) continue;
    const short = await shorten(list, bad.rule);
    const again = (await broken(short))!;
    found.set(bad.rule, `seed ${seed}, ${short.length} of ${length} steps\n${again.message}\n${again.log.join('\n')}\nsteps ${JSON.stringify(short)}`);
  }
  t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(seen).sort())));
  assert.equal(found.size, 0, `${JSON.stringify(often)}\n${[...found].map(([rule, how]) => `== ${rule}: ${how}`).join('\n\n')}`);
});

// Known not to hold yet, found by the same walks: each fails until it is fixed, and then says so.
for (const [what, known, seed] of [
  ['seats MOGA sets on an organization that pays are not fewer than it paid for', 'staff', 3],
  ['a payment lost because WorkOS stayed unreadable leaves something a person sees', 'outage', 1],
] as const)
  test(`known gap: ${what}`, { todo: true }, async (t) => {
    t.mock.method(console, 'error', () => {});
    const bad = await broken(steps(seed, 60), {}, new Set([known]));
    assert.equal(bad, null, bad?.message);
  });
