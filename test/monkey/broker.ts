// A reference machine of the broker's design (docs/decisions/frame-supply.md#broker), for the monkey in
// test/broker-monkey.test.ts. It is the design, not the product: no broker is built. It has what
// formal/frame-supply/Broker.tla leaves out: four clients, a connection cut while both ends live, a process started
// again in a dead one's place, versions that may not meet, two brokers started in one step, and the files a broker is
// rebuilt from.
import { seeded } from './frame-supply.ts';

export { seeded };

/** The design's guards; the monkey turns each off to see its rule break. */
export type Guards = {
  /** a broker starts only while none holds the lock */
  oneLock: boolean;
  /** a new broker lends nothing until it heard from the clients or read their files */
  rebuild: boolean;
  /** an answer is taken only on the connection it was sent on */
  fenced: boolean;
  /** what is asked back is lent again only once given */
  yieldFirst: boolean;
  /** with no broker a client takes no more than its allowance */
  offline: boolean;
  /** a connection closed by a death returns what was held */
  hangup: boolean;
  /** a connection closed while the process lives is counted by its file */
  counted: boolean;
  /** a connection is made only in a version both ends speak */
  versions: boolean;
  /** what is lent is held once the files leave room for it, and goes back when they do not */
  checked: boolean;
  /** with no broker a client takes what the files leave, as the product does; else its allowance, and the budget may be
   * passed by that much: what the broker keeps by itself */
  files: boolean;
};

export const DESIGN: Guards = {
  oneLock: true,
  rebuild: true,
  fenced: true,
  yieldFirst: true,
  offline: true,
  hangup: true,
  counted: true,
  versions: true,
  checked: true,
  files: true,
};
/** The broker by itself: nothing a client looks up covers for a guard of the broker's. */
export const ALONE: Guards = { ...DESIGN, checked: false, files: false };

/** Each step and the action of formal/frame-supply/Broker.tla it stands for ('-': the model has no such action). */
export const ACTIONS = {
  start: 'Start',
  race: 'Start, twice in one step',
  leave: 'BrokerDies (a crash, or leaving when idle)',
  connect: 'Detect, Connect',
  grace: 'Open',
  ask: 'Grant, Notify, Alone',
  recv: 'Receive',
  give: 'Give',
  back: 'Release',
  cut: '-',
  die: 'ClientDies, Drop',
  again: '-',
} as const;
export type Op = keyof typeof ACTIONS;
export type Step = [Op, number];
export const OPS = Object.keys(ACTIONS) as Op[];

const BUDGET = 4;
/** What a client may take with no broker and no look at the files. */
const ALLOW = 1;
/** Versions a broker may speak, by the step's number. */
const SPEAKS: [number, number][] = [
  [1, 2],
  [1, 1],
  [2, 2],
];
/** The clients: frames for later that would fill the budget, two jobs a person asked for (one only speaks the first
 * version), and a newer program's frames. A smaller rank is more pressing. */
const CLIENTS: { need: number; rank: number; speaks: [number, number] }[] = [
  { need: BUDGET, rank: 3, speaks: [1, 2] },
  { need: 2, rank: 2, speaks: [1, 2] },
  { need: 2, rank: 2, speaks: [1, 1] },
  { need: 2, rank: 3, speaks: [2, 2] },
];

type Broker = {
  term: number;
  speaks: [number, number];
  open: boolean;
  /** what it counts for a client connected to it */
  book: Map<number, number>;
  /** what it asked back of a client and was not yet given */
  owe: Map<number, number>;
  /** clients it counts by their file: not connected, and not known to be gone */
  byFile: Set<number>;
};

type Client = {
  alive: boolean;
  /** the term of the broker it is connected to, or 0 */
  conn: number;
  /** this connection's number, or 0: an answer belongs to one connection */
  link: number;
  /** the version this connection speaks */
  version: number;
  held: number;
  /** how much of what it holds it took with no broker */
  alone: number;
};

export class Lender {
  readonly g: Guards;
  brokers: Broker[] = [];
  terms = 0;
  links = 0;
  clients: Client[] = CLIENTS.map(() => ({ alive: true, conn: 0, link: 0, version: 0, held: 0, alone: 0 }));
  /** what each process last wrote of itself; a dead process's file stays until someone drops it */
  files: number[] = CLIENTS.map(() => 0);
  /** answers on their way */
  lent: { to: number; link: number }[] = [];

  constructor(g: Guards) {
    this.g = g;
  }

  private brokerOf(c: Client) {
    return this.brokers.find((b) => b.term === c.conn);
  }

  /** A client whose broker is gone knows it has none. */
  private detect(c: Client) {
    if (c.conn && !this.brokerOf(c)) {
      c.conn = 0;
      c.link = 0;
    }
  }

  private countOf(b: Broker, i: number) {
    if (this.clients[i].conn === b.term) return b.book.get(i) ?? 0;
    return b.byFile.has(i) ? this.files[i] : 0;
  }

  private total(b: Broker) {
    return CLIENTS.reduce((sum, _, i) => sum + this.countOf(b, i), 0);
  }

  /** What the files leave. A dead process's is dropped by whoever reads it. */
  private left() {
    return BUDGET - this.files.reduce((sum, mib, i) => sum + (this.clients[i].alive ? mib : 0), 0);
  }

  private say(i: number) {
    this.files[i] = this.clients[i].held;
  }

  private startOne(speaks: [number, number]) {
    if (this.g.oneLock && this.brokers.length) return;
    this.brokers.push({ term: ++this.terms, speaks, open: !this.g.rebuild, book: new Map(), owe: new Map(), byFile: new Set() });
  }

  private opened(b: Broker) {
    if (!b.open && this.clients.every((c) => !c.alive || c.conn === b.term)) b.open = true;
  }

  step([op, a]: Step) {
    const i = a % CLIENTS.length;
    const c = this.clients[i];
    for (const each of this.clients) this.detect(each);
    switch (op) {
      case 'start':
        if (this.clients.some((x) => x.alive && !x.conn)) this.startOne(SPEAKS[a % SPEAKS.length]);
        break;
      case 'race':
        this.startOne(SPEAKS[a % SPEAKS.length]);
        this.startOne(SPEAKS[(a + 1) % SPEAKS.length]);
        break;
      case 'leave': {
        if (!this.brokers.length) break;
        this.brokers.splice(a % this.brokers.length, 1);
        for (const each of this.clients) this.detect(each);
        break;
      }
      case 'connect': {
        if (!c.alive || c.conn || !this.brokers.length) break;
        const b = this.brokers[a % this.brokers.length];
        const version = Math.min(b.speaks[1], CLIENTS[i].speaks[1]);
        const met = version >= Math.max(b.speaks[0], CLIENTS[i].speaks[0]);
        // refused: it goes on with no broker, and is counted by its file
        if (!met && this.g.versions) break;
        c.conn = b.term;
        c.link = ++this.links;
        c.version = met ? version : CLIENTS[i].speaks[1];
        b.book.set(i, c.held);
        b.owe.delete(i);
        b.byFile.delete(i);
        this.opened(b);
        break;
      }
      case 'grace': {
        // the time a new broker waits is over: whoever did not say hello is counted by its file, if it lives
        const b = this.brokers[a % (this.brokers.length || 1)];
        if (!b || b.open) break;
        this.clients.forEach((x, n) => {
          if (x.alive && x.conn !== b.term) b.byFile.add(n);
        });
        b.open = true;
        break;
      }
      case 'ask': {
        if (!c.alive || c.held >= CLIENTS[i].need) break;
        const b = this.brokerOf(c);
        if (!b) {
          if (this.g.offline && (this.g.files ? this.left() <= 0 : c.alone >= ALLOW)) break;
          c.held++;
          c.alone++;
          this.say(i);
          break;
        }
        if (!b.open || (b.owe.get(i) ?? 0) > 0) break;
        if (this.total(b) < BUDGET) {
          b.book.set(i, (b.book.get(i) ?? 0) + 1);
          this.lent.push({ to: i, link: c.link });
          break;
        }
        // no room: frames for later are asked back, of a client that holds some and was not asked for all of them
        if (CLIENTS[i].rank >= 3) break;
        const from = this.clients.findIndex((x, n) => n !== i && x.alive && x.conn === b.term && CLIENTS[n].rank >= 3 && x.held > (b.owe.get(n) ?? 0));
        if (from < 0) break;
        b.owe.set(from, (b.owe.get(from) ?? 0) + 1);
        if (!this.g.yieldFirst) b.book.set(from, Math.max(0, (b.book.get(from) ?? 0) - 1));
        break;
      }
      case 'recv': {
        if (!this.lent.length) break;
        const [m] = this.lent.splice(a % this.lent.length, 1);
        const to = this.clients[m.to];
        // an answer of a connection that is closed never arrives; unfenced, whatever arrives is taken
        if (!to.alive || (this.g.fenced && m.link !== to.link)) break;
        if (this.g.checked && this.left() <= 0) {
          const from = this.brokerOf(to);
          from?.book.set(m.to, Math.max(0, (from.book.get(m.to) ?? 0) - 1));
          break;
        }
        to.held++;
        this.say(m.to);
        break;
      }
      case 'give': {
        const b = this.brokerOf(c);
        if (!c.alive || !b || !(b.owe.get(i) ?? 0) || !c.held) break;
        c.held--;
        c.alone = Math.min(c.alone, c.held);
        this.say(i);
        b.owe.set(i, b.owe.get(i)! - 1);
        if (this.g.yieldFirst) b.book.set(i, Math.max(0, (b.book.get(i) ?? 0) - 1));
        break;
      }
      case 'back': {
        if (!c.alive || !c.held) break;
        c.held--;
        c.alone = Math.min(c.alone, c.held);
        this.say(i);
        const b = this.brokerOf(c);
        if (b) {
          b.book.set(i, Math.max(0, (b.book.get(i) ?? 0) - 1));
          b.owe.set(i, Math.min(b.owe.get(i) ?? 0, c.held));
        }
        break;
      }
      case 'cut': {
        // the connection closes and both ends live: the broker finds the process there and counts its file
        const b = this.brokerOf(c);
        if (!c.alive || !b) break;
        c.conn = 0;
        c.link = 0;
        b.book.delete(i);
        b.owe.delete(i);
        if (this.g.counted) b.byFile.add(i);
        break;
      }
      case 'die': {
        if (!c.alive) break;
        c.alive = false;
        c.held = 0;
        c.alone = 0;
        const term = c.conn;
        c.conn = 0;
        c.link = 0;
        // its file stays as it was; the broker sees the connection close, or finds the process gone
        if (this.g.hangup)
          for (const b of this.brokers) {
            b.book.delete(i);
            b.owe.delete(i);
            b.byFile.delete(i);
            if (b.term === term) this.opened(b);
          }
        break;
      }
      case 'again': {
        // another process in the dead one's place: it holds nothing and overwrites the file
        if (c.alive) break;
        c.alive = true;
        this.files[i] = 0;
        break;
      }
    }
    for (const b of this.brokers) this.opened(b);
  }

  /** The first rule broken now, or nothing. */
  broken(): string | undefined {
    if (this.brokers.length > 1) return 'OneBroker';
    const held = this.clients.reduce((sum, c) => sum + c.held, 0);
    const alone = this.g.files ? 0 : this.clients.reduce((sum, c) => sum + Math.min(c.alone, ALLOW), 0);
    if (held > BUDGET + alone) return 'NoOverLend';
    for (const [i, c] of this.clients.entries()) {
      const b = this.brokerOf(c);
      if (!b) continue;
      if (c.held > (b.book.get(i) ?? 0)) return 'BookCovers';
      const [lo, hi] = CLIENTS[i].speaks;
      if (c.version < lo || c.version > hi || c.version < b.speaks[0] || c.version > b.speaks[1]) return 'Spoken';
    }
    for (const b of this.brokers)
      for (const [i, c] of this.clients.entries()) if (!c.alive && (b.byFile.has(i) || (b.book.get(i) ?? 0) > 0)) return 'DeadHolding';
    return undefined;
  }
}

/** Walks the steps: answers the first rule broken and where, or nothing. */
export function walk(g: Guards, steps: readonly Step[]): { rule: string; at: number } | null {
  const m = new Lender(g);
  for (const [at, s] of steps.entries()) {
    m.step(s);
    const rule = m.broken();
    if (rule) return { rule, at };
  }
  return null;
}

/** Asking, answers and connecting come up more often, or few walks get past the first broker. */
const OFTEN: Partial<Record<Op, number>> = { ask: 6, recv: 5, connect: 5, start: 3, grace: 2, give: 2 };
const DECK = OPS.flatMap((op) => Array<Op>(OFTEN[op] ?? 1).fill(op));

export function steps(random: () => number, n: number): Step[] {
  return Array.from({ length: n }, () => [DECK[Math.floor(random() * DECK.length)], Math.floor(random() * 12)] as Step);
}

/** Cuts a failing walk down: runs of steps are taken out, long runs first, until none can go while the same rule still
 * breaks. Every step is legal in every state, so any sub-walk is a walk. */
export function shrink(g: Guards, failing: readonly Step[], rule: string): Step[] {
  let now = [...failing];
  const breaks = (t: Step[]) => walk(g, t)?.rule === rule;
  for (let again = true; again;) {
    again = false;
    for (let size = Math.ceil(now.length / 2); size >= 1; size--) {
      for (let i = 0; i + size <= now.length;) {
        const without = [...now.slice(0, i), ...now.slice(i + size)];
        if (breaks(without)) {
          now = without;
          again = true;
        } else i++;
      }
    }
  }
  return now;
}

export const told = (t: readonly Step[]) => t.map(([op, a]) => `${op} ${a}`).join(', ');
