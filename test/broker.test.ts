// The broker as it runs (ops/broker.ts, ops/broker/process.ts): its thread, lock, channel and term, with real sockets.
// Its rules are test/broker-book.test.ts's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { startBroker } from '../ops/broker.ts';
import type { FromBroker, FromClient, Held } from '../ops/broker/messages.ts';
import { home } from '../ops/home.ts';
import { setMemoryCap } from '../ops/memory.ts';
import { holdFile } from '../ops/process-lock.ts';

const info = () => JSON.parse(fs.readFileSync(path.join(home(), 'serve', 'broker.json'), 'utf8')) as { term: number; channel: string };

/** A client that hears what it is told, in order. */
async function client(channel: string) {
  const socket = net.connect(channel);
  await new Promise((ok, fail) => socket.once('connect', ok as () => void).once('error', fail));
  const heard: FromBroker[] = [];
  const waits: ((m: FromBroker) => void)[] = [];
  let rest = '';
  socket.setEncoding('utf8').on('data', (d: string) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop()!;
    for (const l of lines) {
      const m = JSON.parse(l) as FromBroker;
      const w = waits.shift();
      if (w) w(m);
      else heard.push(m);
    }
  });
  const closed = new Promise<void>((ok) => socket.on('close', () => ok()).on('error', () => {}));
  const say = (m: FromClient) => socket.write(JSON.stringify(m) + '\n');
  return {
    socket,
    closed,
    say,
    next: () => (heard.length ? Promise.resolve(heard.shift()!) : new Promise<FromBroker>((ok) => waits.push(ok))),
    hello: (pid: number, holds: Held = {}) => say({ op: 'hello', speaks: [1, 1], pid, role: 'node', least: 0, most: 4096, holds }),
  };
}
const op = (m: FromBroker) => m.op;

test('a broker lends to its clients, asks back, and is started again with a higher term when its thread ends', { timeout: 60_000 }, async (t) => {
  // 4 GiB less what the window keeps: 2560 MiB to lend
  setMemoryCap(4);
  const broker = startBroker();
  t.after(() => broker.stop());
  const channel = await broker.up;
  const first = info();
  assert.equal(first.channel, channel);
  if (process.platform !== 'win32') assert.equal(fs.statSync(channel).mode & 0o077, 0);
  assert.equal(holdFile(path.join(home(), 'serve', 'broker.lock')), null);

  // two processes that live
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => other.kill('SIGKILL'));
  const frames = await client(channel);
  frames.hello(other.pid!, { later: 2000 });
  assert.deepEqual(await frames.next(), { op: 'welcome', version: 1, term: first.term, budget: 2560 });
  const job = await client(channel);
  job.hello(process.pid);
  await job.next();
  job.say({ op: 'ask', id: 1, class: 'asked', mib: 500 });
  assert.deepEqual(await job.next(), { op: 'lent', id: 1, class: 'asked', mib: 500, term: first.term });
  job.say({ op: 'ask', id: 2, class: 'asked', mib: 1000 });
  assert.deepEqual(await job.next(), { op: 'wait', id: 2 });
  assert.deepEqual(await frames.next(), { op: 'give', class: 'later', mib: 940, for: 'asked' });
  frames.say({ op: 'back', class: 'later', mib: 940 });
  assert.deepEqual(await job.next(), { op: 'lent', id: 2, class: 'asked', mib: 1000, term: first.term });
  assert.equal(broker.clients(), 1);

  // the process that holds the frames dies: its room is lent at once
  job.say({ op: 'ask', id: 3, class: 'asked', mib: 1060 });
  assert.equal(op(await job.next()), 'wait');
  const gone = new Promise((ok) => other.once('exit', ok));
  other.kill('SIGKILL');
  await gone;
  frames.socket.destroy();
  assert.deepEqual(await job.next(), { op: 'lent', id: 3, class: 'asked', mib: 1060, term: first.term });

  // what is no message ends the connection, and only that one
  const odd = await client(channel);
  odd.socket.write('GET / HTTP/1.1\r\n\r\n');
  await odd.closed;

  await broker.thread()!.terminate();
  await job.closed;
  const until = Date.now() + 20_000;
  while (info().term === first.term && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  assert.equal(info().term, first.term + 1);
  // it says what it holds and asks for nothing again
  const back = await client(info().channel);
  back.hello(process.pid, { asked: 2560 });
  assert.equal(op(await back.next()), 'welcome');
  back.say({ op: 'ask', id: 4, class: 'asked', mib: 1 });
  assert.equal(op(await back.next()), 'wait');
  back.say({ op: 'back', class: 'asked', mib: 60 });
  assert.equal(op(await back.next()), 'lent');

  await broker.stop();
  assert.equal(op(await back.next()), 'bye');
  const free = holdFile(path.join(home(), 'serve', 'broker.lock'));
  assert.ok(free);
  free();
});
