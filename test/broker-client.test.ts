// What MOGA's Node processes borrow, asked of a broker that runs (ops/broker/client.ts, ops/memory-pool.ts), and what
// they do when it dies. SEED=2102 node scripts/tests.ts fast test/broker-client.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Effect } from 'effect';
import { startBroker } from '../ops/broker.ts';
import { Client } from '../ops/broker/client.ts';
import type { FromClient } from '../ops/broker/messages.ts';
import { home } from '../ops/home.ts';
import { holdMemory, holdMemorySoon, keepForLater, leasePages, unanswered } from '../ops/memory-lease.ts';
import { reserveChild } from '../ops/memory-ledger.ts';
import { COST, setMemoryCap } from '../ops/memory.ts';
import { seeded } from './monkey/broker.ts';

const seed = Number(process.env.SEED ?? 2102);
/** 4 GiB less what every budget keeps for the window. */
const LENDABLE = 2560;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, holds: () => boolean) {
  const end = Date.now() + 20_000;
  while (!holds()) {
    assert.ok(Date.now() < end, what);
    await wait(5);
  }
}
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((ok, no) => ([resolve, reject] = [ok, no]));
  return { promise, resolve, reject };
}
/** Pages leased until `end` is called. */
async function pages(want: number) {
  const { promise: over, resolve: end } = later<void>();
  const { promise: got, resolve, reject } = later<number>();
  const done = Effect.runPromise(
    Effect.scoped(
      Effect.flatMap(leasePages('page', want), (n) =>
        Effect.promise(() => {
          resolve(n);
          return over;
        }),
      ),
    ),
  ).catch(reject);
  return { n: await got, end: () => (end(), done) };
}

test('jobs borrow of the broker: all they want, what is left, and what others keep for later', { timeout: 60_000 }, async (t) => {
  setMemoryCap(4);
  const broker = startBroker();
  t.after(() => broker.stop());
  await broker.up;
  // the first look for a broker finds one; until it has answered, the files decide
  holdMemory(0.1)?.();
  await until('the broker is asked', () => {
    const release = holdMemory(0.1, { class: 'upkeep' });
    release?.();
    return !release && unanswered();
  });

  const many = await pages(6);
  assert.equal(many.n, 6);
  let given = 0;
  let back: (() => void) | undefined;
  const kept = await holdMemorySoon(0.4, {
    class: 'later',
    giveBack: () => {
      given++;
      back!();
    },
  });
  back = kept;
  assert.ok(kept);
  await many.end();
  // the rest of the budget and what was kept for later
  const all = await pages(8);
  assert.equal(all.n, 8);
  assert.equal(given, 1);
  // a full account: one page past it
  const past = await pages(1);
  assert.equal(past.n, 1);
  // a page kept for the next still is not in use
  const drop = later<void>();
  const inUse = keepForLater(COST.page.base + COST.page.each, drop.resolve);
  const asked = pages(1);
  await drop.promise;
  inUse();
  await all.end();
  await (await asked).end();
  await past.end();
});

test('what one broker was told of and the next lent goes back whichever way it was taken', { timeout: 60_000 }, async (t) => {
  setMemoryCap(4);
  const broker = startBroker();
  t.after(() => broker.stop());
  await broker.up;
  const lends = (gib: number) =>
    until(`${gib} GiB is lent`, () => {
      const release = holdMemory(gib);
      release?.();
      return !!release && !unanswered();
    });
  const answers = () =>
    until('a broker answers', () => {
      const release = holdMemory(0.1, { class: 'upkeep' });
      release?.();
      return !release && unanswered();
    });
  const term = () => (JSON.parse(fs.readFileSync(path.join(home(), 'serve', 'broker.json'), 'utf8')) as { term: number }).term;
  for (const take of [() => holdMemory(0.5), () => holdMemory(0.5, { now: true }), () => reserveChild(512)]) {
    await answers();
    let release: (() => void) | undefined;
    await until('half a GiB is held', () => !!(release = take()));
    const last = term();
    void broker.thread()!.terminate();
    await until('the next broker is up', () => term() > last);
    await answers();
    release!();
    await lends(2.4);
  }
});

const child = `
import fs from 'node:fs';
import { holdMemory, nextTry, unanswered } from ${JSON.stringify(pathToFileURL(path.resolve('ops/memory-lease.ts')).href)};
import { seeded } from ${JSON.stringify(pathToFileURL(path.resolve('test/monkey/broker.ts')).href)};
const [log, seed] = process.argv.slice(-2);
const random = seeded(Number(seed));
const until = Date.now() + 5000;
let n = 0;
let asked = 0;
// one line a change, in the order they happened: more is said once it is held, less before it is given
const say = (mib) => fs.appendFileSync(log, process.pid + ' ' + mib + '\\n');
async function worker() {
  while (Date.now() < until) {
    const later = random() < 0.4;
    const mib = 100 + Math.floor(random() * 900);
    let given = false;
    const release = holdMemory(mib / 1024, later ? { class: 'later', giveBack: () => (given = true) } : { class: 'asked' });
    if (!release) {
      if (unanswered()) asked++;
      await nextTry(random() * 200);
      continue;
    }
    say(mib);
    n++;
    const end = Date.now() + random() * 150;
    while (Date.now() < end && !given) await new Promise((r) => setTimeout(r, 3));
    say(-mib);
    release();
    await new Promise((r) => setTimeout(r, random() * 20));
  }
}
await Promise.all([worker(), worker(), worker()]);
console.log(n + ' ' + asked);
`;

test(`processes that borrow at once never hold more than there is, whatever becomes of the broker, seed ${seed}`, { timeout: 90_000 }, async (t) => {
  setMemoryCap(4);
  const random = seeded(seed);
  const log = path.join(home(), 'held.log');
  const program = path.join(home(), 'borrows.ts');
  fs.writeFileSync(log, '');
  fs.writeFileSync(program, child);
  const broker = startBroker();
  t.after(() => broker.stop());
  const runs = [0, 1, 2, 3].map((i) => {
    const p = spawn(process.execPath, [program, log, String(seed + i)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    return new Promise<number[]>((ok) => p.on('close', () => ok(out.split(' ').map(Number))));
  });
  let killed = 0;
  let over = false;
  const done = Promise.all(runs).finally(() => (over = true));
  while (!over) {
    await wait(300 + random() * 900);
    if (over) break;
    void broker.thread()?.terminate();
    killed++;
  }
  const borrowed = await done;
  assert.ok(
    borrowed.every(([n, asked]) => n > 5 && asked > 5),
    `borrowed and asked of a broker, each: ${borrowed.join(' | ')}`,
  );
  assert.ok(killed > 2, `${killed} brokers ended`);
  let held = 0;
  let peak = 0;
  for (const line of fs.readFileSync(log, 'utf8').trim().split('\n')) {
    held += Number(line.split(' ')[1]);
    peak = Math.max(peak, held);
    assert.ok(held <= LENDABLE, `SEED=${seed}: ${held} MiB held of ${LENDABLE}`);
  }
  assert.ok(peak > LENDABLE / 2, `${peak} at most`);
});

/** A broker that answers what `answer` says and keeps what it was told. */
async function pretend(
  t: { after(f: () => void): void },
  answer: (m: FromClient) => object | undefined,
  claim: (mib: number, kept: number) => (() => void) | undefined = () => () => {},
) {
  const heard: FromClient[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((s) => {
    sockets.add(s);
    s.setEncoding('utf8').on('error', () => {});
    s.on('data', (d: string) => {
      for (const line of d.trim().split('\n')) {
        const m = JSON.parse(line) as FromClient;
        heard.push(m);
        const a = m.op === 'hello' ? { op: 'welcome', version: 1, term: 1, budget: LENDABLE } : answer(m);
        if (a) s.write(JSON.stringify(a) + '\n');
      }
    });
  });
  const name = `moga-pretend-${process.pid}-${heard.length}-${Math.floor(performance.now())}`;
  const channel = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join('/tmp', name);
  await new Promise<void>((ok) => server.listen(channel, ok));
  t.after(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });
  fs.mkdirSync(path.join(home(), 'serve'), { recursive: true });
  fs.writeFileSync(path.join(home(), 'serve', 'broker.json'), JSON.stringify({ term: 1, channel }));
  const client = new Client({ holds: () => ({}), give() {}, claim });
  t.after(() => client.close());
  await until('the client is welcome', () => client.on());
  return { client, heard };
}

test('room lent for an ask given up meanwhile goes back', { timeout: 30_000 }, async (t) => {
  const { client, heard } = await pretend(t, (m) => {
    if (m.op === 'ask') return { op: 'wait', id: m.id };
    if (m.op === 'drop') return { op: 'lent', id: m.id, class: 'asked', mib: 100, term: 1 };
  });
  client.take('asked', 100);
  await until('it comes back', () => heard.some((m) => m.op === 'back' && m.class === 'asked' && m.mib === 100));
});

test('a broker that never answers is left, and the files decide again', { timeout: 30_000 }, async (t) => {
  const { client } = await pretend(t, () => undefined);
  assert.equal(client.take('asked', 100), 0);
  await until('it is left', () => !client.on());
});

test('room lent that a process without the broker took meanwhile is not held twice', { timeout: 30_000 }, async (t) => {
  // the order that needs luck with real processes: the broker has lent, another has claimed it by the files, and the
  // loan arrives
  let taken = LENDABLE;
  const claim = (mib: number, kept: number) => (taken + mib + kept <= LENDABLE ? () => {} : undefined);
  const lend = (m: FromClient) => (m.op === 'ask' ? { op: 'lent', id: m.id, class: 'asked', mib: 100, term: 1 } : undefined);
  const { client, heard } = await pretend(t, lend, claim);
  assert.equal(client.take('asked', 100), 0);
  await until('it goes back', () => {
    assert.equal(typeof client.take('asked', 100), 'number', 'it is not held');
    return heard.some((m) => m.op === 'back' && m.class === 'asked' && m.mib === 100);
  });
  assert.equal(client.kept(), 0);
  // the other is done: it is asked for again, and held
  taken = 0;
  await until('it is lent again', () => typeof client.take('asked', 100) === 'object');
});
