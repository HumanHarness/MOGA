// Starts the broker (broker/process.ts) on a thread of the shared serve, and again when it ends while the serve lives
// (docs/decisions/frame-supply.md#broker-where). To its clients that is a broker that died, and the next has a higher
// term. A thread and not the serve's own, because a call that holds that one would hold every ask on the device.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { BrokerSays } from './broker/process.ts';

/** The thread's program: its source in a checkout, dist/broker.js beside dist/moga.js in a package. */
const brokerProgram = () => {
  const source = path.resolve(import.meta.dirname, 'broker', 'process.ts');
  return fs.existsSync(source) ? source : path.resolve(import.meta.dirname, '../dist/broker.js');
};

/** Between a thread that ended and the next: one that cannot start is not started without end. */
const AGAIN_MS = { first: 100, most: 10_000 };

export type Broker = {
  /** connected processes the serve did not start itself: they keep it from leaving */
  clients(): number;
  /** where it listens, once it does */
  up: Promise<string>;
  /** the thread that runs it now (tests) */
  thread(): Worker | undefined;
  stop(): Promise<void>;
};

/** `failed` hears what ended a thread that did not end in order. */
export function startBroker(failed: (e: Error) => void = () => {}): Broker {
  let clients = 0;
  let thread: Worker | undefined;
  let again: NodeJS.Timeout | undefined;
  let wait = AGAIN_MS.first;
  let stopped = false;
  let resolve: (channel: string) => void;
  const up = new Promise<string>((ok) => (resolve = ok));
  const start = () => {
    // sched: exempt it waits for messages and holds nothing but its own 10 MB
    thread = new Worker(brokerProgram(), { execArgv: [] });
    thread.on('message', (m: BrokerSays) => {
      if ('clients' in m) clients = m.clients;
      else {
        wait = AGAIN_MS.first;
        resolve(m.up);
      }
    });
    // after the listener, which would hold the process again
    thread.unref();
    thread.on('error', failed);
    thread.once('exit', () => {
      clients = 0;
      thread = undefined;
      if (stopped) return;
      again = setTimeout(start, wait).unref();
      wait = Math.min(AGAIN_MS.most, wait * 2);
    });
  };
  start();
  return {
    clients: () => clients,
    up,
    thread: () => thread,
    async stop() {
      stopped = true;
      clearTimeout(again);
      const ending = thread;
      if (!ending) return;
      const gone = new Promise((done) => ending.once('exit', done));
      ending.ref();
      ending.postMessage('stop');
      await gone;
    },
  };
}
