// The broker's book (ops/broker/book.ts) under the monkey of test/broker-book.test.ts: brokers that die and start again,
// four clients that ask, are lent, take by the files, are asked back, cut off, die and come again, and messages on their
// way in between, in order on one connection and in any order between two. What a client says of its holdings is
// ops/broker/booked.ts's. The rules are those of formal/frame-supply/Broker.tla.
import { Book } from '../../ops/broker/book.ts';
import { Booked } from '../../ops/broker/booked.ts';
import type { FromBroker, FromClient, Versions } from '../../ops/broker/messages.ts';
import type { MemoryClass } from '../../ops/memory-classes.ts';

const BUDGET = 8;
/** What a client may take by the files: with no broker, or as one that cannot wait for its answer. */
const ALLOW = 1;
const PATIENCE = 20;
/** Frames for later that would fill the budget, two jobs a person asked for, and a program that speaks a newer version. */
const KINDS: { need: number; class: MemoryClass; speaks: Versions }[] = [
  { need: BUDGET, class: 'later', speaks: [1, 2] },
  { need: 5, class: 'asked', speaks: [1, 1] },
  { need: 4, class: 'asked', speaks: [1, 2] },
  { need: 3, class: 'ahead', speaks: [2, 2] },
];
const BROKERS: Versions[] = [
  [1, 1],
  [1, 2],
  [2, 2],
];

export const OPS = [
  'start',
  'end',
  'connect',
  'grace',
  'look',
  'ask',
  'reserve',
  'drop',
  'hear',
  'answer',
  'give',
  'keep',
  'back',
  'cut',
  'die',
  'time',
] as const;
export type Op = (typeof OPS)[number];
export type Step = [Op, number];

type Client = {
  pid: number;
  alive: boolean;
  link: number;
  version: number;
  held: number;
  /** taken by the files, and of that what was taken on this connection */
  alone: number;
  unasked: number;
  welcome: boolean;
  booked: Booked;
  /** its ask that is neither answered nor dropped: its id, and how much */
  asked?: { id: number; mib: number };
  /** what it was asked to give back */
  owes: number;
};

export class World {
  book?: Book;
  speaks: Versions = [1, 1];
  term = 0;
  now = 0;
  links = 0;
  ids = 0;
  pids = 100;
  clients: Client[] = KINDS.map(() => this.fresh());
  up: { link: number; m: FromClient }[] = [];
  down: { link: number; m: FromBroker }[] = [];

  private fresh(): Client {
    return { pid: ++this.pids, alive: true, link: 0, version: 0, held: 0, alone: 0, unasked: 0, welcome: false, booked: new Booked(), owes: 0 };
  }

  /** What the files say: of those that live. */
  private files() {
    return new Map(this.clients.filter((c) => c.alive && c.held).map((c) => [c.pid, c.held]));
  }

  private close(c: Client) {
    const link = c.link;
    this.up = this.up.filter((x) => x.link !== link);
    this.down = this.down.filter((x) => x.link !== link);
    Object.assign(c, { link: 0, asked: undefined, owes: 0, unasked: 0, welcome: false });
    return link;
  }

  private tell(c: Client, m: FromClient) {
    this.up.push({ link: c.link, m });
  }

  /** Brings the broker's book to what is held, as ops/broker/client.ts does after each change. */
  private settle(c: Client) {
    if (!c.link || !c.welcome) return;
    for (const m of c.booked.settle({ [KINDS[this.clients.indexOf(c)]!.class]: c.held })) this.tell(c, m);
  }

  /** The oldest message of one connection that has any. */
  private next<T extends { link: number }>(queue: T[], a: number): T | undefined {
    const links = [...new Set(queue.map((x) => x.link))];
    const at = queue.findIndex((x) => x.link === links[a % links.length]);
    return at < 0 ? undefined : queue.splice(at, 1)[0];
  }

  step([op, a]: Step): void {
    const i = a % this.clients.length;
    const c = this.clients[i]!;
    const kind = KINDS[i]!;
    switch (op) {
      case 'start':
        if (this.book) break;
        this.speaks = BROKERS[a % BROKERS.length]!;
        this.book = new Book(
          { term: ++this.term, speaks: this.speaks, budget: () => BUDGET, windowFree: 0, patience: PATIENCE },
          this.files(),
          (link, m) => void this.down.push({ link, m }),
        );
        break;
      case 'end':
        this.book = undefined;
        for (const each of this.clients) this.close(each);
        break;
      case 'connect':
        if (!this.book || !c.alive || c.link) break;
        c.link = ++this.links;
        c.booked = new Booked({ [kind.class]: c.held });
        this.tell(c, { op: 'hello', speaks: kind.speaks, pid: c.pid, role: 'node', least: 0, most: kind.need, holds: { [kind.class]: c.held } });
        break;
      case 'grace':
        this.book?.grace(this.now);
        break;
      case 'look':
        this.book?.files(this.files(), this.now);
        break;
      case 'ask':
        if (!c.alive || c.asked || c.held >= kind.need) break;
        if (c.link) {
          c.asked = { id: ++this.ids, mib: 1 + (a % (kind.need - c.held)) };
          this.tell(c, { op: 'ask', id: c.asked.id, class: kind.class, mib: c.asked.mib, ...(a % 2 ? { least: 1 } : {}) });
        } else this.byFiles(c);
        break;
      case 'reserve':
        if (c.alive && c.held < kind.need) this.byFiles(c);
        break;
      case 'drop':
        if (!c.asked) break;
        this.tell(c, { op: 'drop', id: c.asked.id });
        c.asked = undefined;
        break;
      case 'hear': {
        const x = this.next(this.up, a);
        const from = x && this.clients.find((y) => y.link === x.link);
        if (x && from && !this.book!.said(x.link, x.m, this.now)) this.book!.closed(this.close(from), this.files().get(from.pid) ?? 0, this.now);
        break;
      }
      case 'answer': {
        const x = this.next(this.down, a);
        const to = x && this.clients.find((y) => y.link === x.link);
        if (x && to) this.answered(to, x.m, KINDS[this.clients.indexOf(to)]!.class);
        break;
      }
      case 'give': {
        const n = Math.min(c.owes, c.held);
        c.owes = 0;
        if (n) this.free(c, n);
        break;
      }
      case 'keep':
        // it takes what it was asked for into use, and gives nothing
        if (!c.link || !c.held) break;
        c.owes = 0;
        this.tell(c, { op: 'moved', from: kind.class, to: 'now', mib: 1 });
        this.tell(c, { op: 'moved', from: 'now', to: kind.class, mib: 1 });
        break;
      case 'back':
        if (c.alive && c.held) this.free(c, 1 + (a % c.held));
        break;
      case 'cut':
        if (c.link) this.book!.closed(this.close(c), this.files().get(c.pid) ?? 0, this.now);
        break;
      case 'die': {
        const link = this.close(c);
        // another process in its place
        this.clients[i] = this.fresh();
        if (link) this.book!.closed(link, undefined, this.now);
        else this.book?.files(this.files(), this.now);
        break;
      }
      case 'time':
        this.now += PATIENCE / 2;
        break;
    }
  }

  private byFiles(c: Client) {
    if (c.alone >= ALLOW) return;
    c.held++;
    c.alone++;
    if (c.link) c.unasked++;
    this.settle(c);
  }

  private free(c: Client, mib: number) {
    c.held -= mib;
    c.alone = Math.min(c.alone, c.held);
    c.unasked = Math.min(c.unasked, c.held);
    this.settle(c);
  }

  private answered(c: Client, m: FromBroker, cls: MemoryClass) {
    if (m.op === 'welcome') {
      c.version = m.version;
      c.welcome = true;
      this.settle(c);
    } else if (m.op === 'lent') {
      c.booked.lent(cls, m.mib);
      if (c.asked?.id === m.id) {
        c.held += m.mib;
        c.asked = undefined;
      }
      this.settle(c);
    } else if (m.op === 'give') c.owes += m.mib;
  }

  /** The first rule broken now, or nothing. */
  broken(): string | undefined {
    const held = this.clients.reduce((n, c) => n + c.held, 0);
    const alone = this.clients.reduce((n, c) => n + c.alone, 0);
    if (held > BUDGET + alone) return 'NoOverLend';
    for (const [i, c] of this.clients.entries()) {
      const counted = this.book?.counts(c.link);
      if (counted !== undefined && c.held - c.unasked > counted) return 'BookCovers';
      // nothing on its way between the two: the book has what is held, however it was taken and first told of
      const quiet = c.welcome && ![...this.up, ...this.down].some((x) => x.link === c.link);
      if (counted !== undefined && quiet && counted !== c.held) return 'BookExact';
      const [lo, hi] = KINDS[i]!.speaks;
      if (counted !== undefined && c.version && (c.version < lo || c.version > hi)) return 'Spoken';
    }
    // nobody holds, everyone was heard, and nothing is on its way: what is left in the book is of the dead
    const idle = !held && !this.up.length && !this.down.length && !this.clients.some((c) => c.asked);
    if (this.book && idle && this.book.total() > 0) {
      this.book.files(this.files(), this.now);
      if (this.book.total() > 0) return 'DeadHolding';
    }
    return undefined;
  }

  /** Every message arrives from here on, what is asked back is given and jobs end: whether each ask is lent. */
  served(): boolean {
    this.step(['start', 1]);
    for (let round = 0; round < 60; round++) {
      this.step(['time', 0]);
      this.step(['look', 0]);
      this.step(['grace', 0]);
      for (let i = 0; i < KINDS.length; i++) {
        this.step(['connect', i]);
        while (this.up.length) this.step(['hear', 0]);
        while (this.down.length) this.step(['answer', 0]);
        this.step(['give', i]);
        const c = this.clients[i]!;
        // a job that waits for nothing ends; frames for later stay until they are asked back
        if (KINDS[i]!.class !== 'later' && !c.asked && c.held) this.free(c, c.held);
      }
    }
    return this.clients.every((c, i) => KINDS[i]!.class === 'later' || !c.asked);
  }
}

/** Walks the steps: the first rule broken and where, or nothing. */
export function walk(steps: readonly Step[]): { rule: string; at: number } | null {
  const w = new World();
  for (const [at, s] of steps.entries()) {
    w.step(s);
    const rule = w.broken();
    if (rule) return { rule, at };
  }
  return w.served() ? null : { rule: 'Served', at: steps.length - 1 };
}

const OFTEN: Partial<Record<Op, number>> = { ask: 8, hear: 14, answer: 12, connect: 6, start: 3, look: 2, give: 4, back: 2 };
const DECK = OPS.flatMap((op) => Array<Op>(OFTEN[op] ?? 1).fill(op));
export const steps = (random: () => number, n: number): Step[] =>
  Array.from({ length: n }, () => [DECK[Math.floor(random() * DECK.length)]!, Math.floor(random() * 60)]);

/** Cuts a failing walk down to the steps that matter. Every step is legal in every state, so any part is a walk. */
export function shrink(failing: readonly Step[], rule: string): Step[] {
  let now = [...failing];
  for (let size = Math.ceil(now.length / 2); size >= 1; size = size > 1 ? Math.ceil(size / 2) : 0)
    for (let i = 0; i + size <= now.length;) {
      const without = [...now.slice(0, i), ...now.slice(i + size)];
      if (walk(without)?.rule === rule) now = without;
      else i++;
    }
  return now;
}
