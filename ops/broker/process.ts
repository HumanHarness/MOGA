// The broker: a thread of the shared `moga serve` that lends the device's memory to every MOGA process
// (docs/decisions/frame-supply.md#broker). The rules are book.ts's; this is its lock, its channel, its clock and what it
// reads of the files. Only one broker of a MOGA home holds <home>/serve/broker.lock, and it alone writes broker.json
// beside it: where it listens and its term, one more than the last. Started by ops/broker.ts; in a package it is
// dist/broker.js (scripts/bundle.ts).
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { parentPort } from 'node:worker_threads';
import { home } from '../home.ts';
import { alive, heldByPid, wantMemory } from '../memory-ledger.ts';
import { memoryBudget, MIB_PER_GIB, UI_GIB } from '../memory.ts';
import { holdFile } from '../process-lock.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import { Book } from './book.ts';
import { fromClient, SPEAKS, type FromBroker, type Hello } from './messages.ts';

/** How long a new broker waits for the processes there are to say what they hold. A client that lost its broker looks for
 * the next every quarter of a second. */
const GRACE_MS = 1500;
/** How long one asked to give back is waited for: a preview gives back between two draws, and may be drawing. */
const PATIENCE_MS = 1000;
/** How often it looks at what nobody tells it: files, the budget, those who do not answer. */
const LOOK_MS = 500;
/** A line longer than any message: no client of this protocol. */
const LONGEST = 64 * 1024;

/** What the thread tells the serve. */
export type BrokerSays = { up: string } | { clients: number };

const file = (name: string) => path.join(home(), 'serve', name);
const say = (m: BrokerSays) => parentPort?.postMessage(m);
const mib = (gib: number) => Math.max(0, Math.round(gib * MIB_PER_GIB));

/** On Windows only the user may write to a pipe of theirs, and the broker says nothing to whoever has written nothing. */
const place = () => (process.platform === 'win32' ? `\\\\.\\pipe\\moga-broker-${randomBytes(16).toString('hex')}` : file('broker.sock'));

function lastTerm(): number {
  try {
    const { term } = JSON.parse(fs.readFileSync(file('broker.json'), 'utf8')) as { term: number };
    return Number.isSafeInteger(term) && term > 0 ? term : 0;
  } catch {
    // the first of this home
    return 0;
  }
}

async function broker(free: () => void) {
  let budget = { at: -Infinity, mib: 0 };
  const lendable = () => {
    const at = performance.now();
    if (at - budget.at >= LOOK_MS) budget = { at, mib: mib(memoryBudget() - UI_GIB) };
    return budget.mib;
  };

  const sockets = new Map<number, net.Socket>();
  const send = (link: number, m: FromBroker) => void sockets.get(link)?.write(JSON.stringify(m) + '\n');
  const term = lastTerm() + 1;
  const book = new Book({ term, speaks: SPEAKS, budget: lendable, windowFree: mib(UI_GIB), patience: PATIENCE_MS }, heldByPid() ?? new Map(), send);

  let told = 0;
  const tell = () => {
    const clients = book.others(process.pid);
    if (clients !== told) say({ clients: (told = clients) });
  };
  // a process that knows only the files gives back what it keeps for later when one of them says that somebody waits
  let enough: (() => void) | undefined;
  const want = () => {
    if (book.short()) enough ??= wantMemory();
    else {
      enough?.();
      enough = undefined;
    }
  };
  let read = performance.now();
  const readFiles = () => {
    read = performance.now();
    const now = heldByPid();
    if (now) book.files(now, read);
  };

  let links = 0;
  const server = net.createServer((socket) => {
    const link = ++links;
    let hello: Hello | undefined;
    let rest = '';
    sockets.set(link, socket);
    socket.setEncoding('utf8');
    socket.on('error', () => {}); // its close follows
    socket.on('close', () => {
      sockets.delete(link);
      if (!hello) return;
      const pid = hello.pid;
      book.closed(link, alive(pid) ? (heldByPid()?.get(pid) ?? 0) : undefined, performance.now());
      want();
      tell();
    });
    socket.on('data', (d: string) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop()!;
      if (rest.length > LONGEST) return void socket.destroy();
      for (const line of lines) {
        const m = fromClient(line);
        if (!m) return void socket.destroy();
        // one that knows only the files may have taken some since the last look
        if (m.op === 'ask' && performance.now() - read > 50) readFiles();
        if (!book.said(link, m, performance.now())) return void socket.end();
        if (m.op === 'hello') {
          hello = m;
          tell();
        }
      }
      want();
    });
  });

  const channel = place();
  // the lock says that whoever listened there is gone
  if (process.platform !== 'win32') fs.rmSync(channel, { force: true });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(channel, resolve);
  });
  if (process.platform !== 'win32') fs.chmodSync(channel, 0o600);
  writeFileAtomic(file('broker.json'), JSON.stringify({ term, channel }) + '\n', { mode: 0o600 });
  say({ up: channel });

  const began = performance.now();
  const look = setInterval(() => {
    readFiles();
    if (!book.lends() && read - began >= GRACE_MS) book.grace(read);
    want();
  }, LOOK_MS);

  // the serve ends: a client goes on with what it was lent, and says it to the next broker
  parentPort?.once('message', () => {
    clearInterval(look);
    enough?.();
    for (const [link, socket] of sockets) {
      send(link, { op: 'bye' });
      socket.destroySoon();
    }
    server.close();
    free();
    process.exit();
  });
}

const free = holdFile(file('broker.lock'));
// another serve's has it, or that of a thread that is ending: ops/broker.ts tries again
if (free) await broker(free);
else process.exit();
