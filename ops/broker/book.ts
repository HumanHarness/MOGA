// The broker's book: who holds how much of the device's memory, who waits, and who is asked to give back
// (docs/decisions/frame-supply.md#broker; model formal/frame-supply/Broker.tla). It holds no socket, clock or file: a
// broker (process.ts) hands it what is said and what the files say, and sends what it answers. test/monkey/broker.ts
// walks it.
import { CLASSES, type MemoryClass } from '../memory-classes.ts';
import { shared, type FromBroker, type FromClient, type Held, type Hello, type Versions } from './messages.ts';

export type Rules = {
  term: number;
  speaks: Versions;
  /** what may be lent, in MiB */
  budget: () => number;
  /** what the budget keeps for the Studio's window already */
  windowFree: number;
  /** how long one asked to give back is waited for, in ms, before others are asked too */
  patience: number;
};

type Client = {
  hello: Hello;
  /** lent, and what it said it held as it came */
  lent: Record<MemoryClass, number>;
  /** what it last said it holds */
  said: Held;
  measured: number;
  /** asked back and not yet given: until when others are not asked for the same */
  owes: { class: MemoryClass; mib: number; until: number }[];
};
type Ask = { link: number; id: number; class: MemoryClass; mib: number; least: number; told: boolean };

const rank = (c: MemoryClass) => CLASSES.indexOf(c);
const sum = (h: Held) => CLASSES.reduce((n, c) => n + (h[c] ?? 0), 0);

export class Book {
  readonly rules: Rules;
  private clients = new Map<number, Client>();
  /** the most pressing first, then whoever asked first */
  private waiting: Ask[] = [];
  /** processes that are not connected and not known to be gone, by pid: what their files say, in MiB */
  private byFile = new Map<number, number>();
  /** pids there were when this broker started, not yet heard from */
  private expected: Set<number>;
  private open = false;
  private send: (link: number, m: FromBroker) => void;

  constructor(rules: Rules, before: ReadonlyMap<number, number>, send: (link: number, m: FromBroker) => void) {
    this.rules = rules;
    this.byFile = new Map(before);
    this.expected = new Set(before.keys());
    this.send = send;
    this.open = !this.expected.size;
  }

  private count(c: Client): number {
    const n = Math.max(sum(c.lent), sum(c.said), c.measured);
    return c.hello.role === 'window' ? Math.max(0, n - this.rules.windowFree) : n;
  }

  private connected() {
    return new Set([...this.clients.values()].map((c) => c.hello.pid));
  }

  /** MiB counted as held on the device. */
  total(): number {
    const connected = this.connected();
    let n = 0;
    for (const c of this.clients.values()) n += this.count(c);
    for (const [pid, mib] of this.byFile) if (!connected.has(pid)) n += mib;
    return n;
  }

  /** Whether it lends yet: a new one first hears what is held. */
  lends(): boolean {
    return this.open;
  }

  /** Whether an ask waits for room that processes which know only the files keep for later. One of that class itself takes
   * nothing from them. */
  short(): boolean {
    if (!this.open || !this.waiting.some((w) => rank(w.class) < rank('later'))) return false;
    const connected = this.connected();
    return [...this.byFile.keys()].some((pid) => !connected.has(pid));
  }

  /** Connected processes, but for those `parent` started. */
  others(parent: number): number {
    return [...this.clients.values()].filter((c) => c.hello.pid !== parent && c.hello.parent !== parent).length;
  }

  counts(link: number): number | undefined {
    const c = this.clients.get(link);
    return c && Math.max(sum(c.lent), sum(c.said), c.measured);
  }

  /** What the files of processes say now, by pid, of those that live. */
  files(now: ReadonlyMap<number, number>, at: number): void {
    this.byFile = new Map(now);
    for (const pid of this.expected) if (!now.has(pid)) this.expected.delete(pid);
    this.heard(at);
  }

  /** The time a new broker waits is over: who said nothing is counted by its file. */
  grace(at: number): void {
    this.expected.clear();
    this.heard(at);
  }

  private heard(at: number) {
    if (!this.expected.size) this.open = true;
    this.lend(at);
  }

  /** What the client on `link` says; false when it cannot stay connected. A link is never used again. */
  said(link: number, m: FromClient, at: number): boolean {
    if (m.op === 'hello') return !this.clients.has(link) && this.hello(link, m, at);
    const c = this.clients.get(link);
    if (!c) return false;
    switch (m.op) {
      case 'ask':
        if ((m.least ?? m.mib) > this.rules.budget()) this.send(link, { op: 'never', id: m.id, budget: this.rules.budget() });
        else {
          const ask: Ask = { link, id: m.id, class: m.class, mib: m.mib, least: m.least ?? m.mib, told: false };
          const after = this.waiting.findIndex((w) => rank(w.class) > rank(m.class));
          this.waiting.splice(after < 0 ? this.waiting.length : after, 0, ask);
        }
        break;
      case 'drop':
        this.waiting = this.waiting.filter((w) => w.link !== link || w.id !== m.id);
        break;
      case 'back':
        this.returned(c, m.class, m.mib);
        this.settle(c, m.class, m.mib);
        break;
      case 'moved': {
        for (const held of [c.lent, (c.said = { ...c.said })] as Held[]) {
          const mib = Math.min(m.mib, held[m.from] ?? 0);
          held[m.from] = (held[m.from] ?? 0) - mib;
          held[m.to] = (held[m.to] ?? 0) + mib;
        }
        // no longer there to be given
        this.settle(c, m.from, m.mib);
        break;
      }
      case 'holds':
        c.said = m.holds;
        c.measured = m.measured ?? 0;
        break;
      case 'bye':
        return false;
    }
    this.lend(at);
    return true;
  }

  private hello(link: number, m: Hello, at: number): boolean {
    const version = shared(this.rules.speaks, m.speaks);
    if (version === undefined) {
      this.send(link, { op: 'refused', speaks: this.rules.speaks });
      return false;
    }
    const lent = Object.fromEntries(CLASSES.map((c) => [c, m.holds[c] ?? 0])) as Client['lent'];
    this.clients.set(link, { hello: m, lent, said: m.holds, measured: 0, owes: [] });
    this.expected.delete(m.pid);
    this.send(link, { op: 'welcome', version, term: this.rules.term, budget: this.rules.budget() });
    this.heard(at);
    return true;
  }

  private returned(c: Client, cls: MemoryClass, mib: number) {
    c.lent[cls] = Math.max(0, c.lent[cls] - mib);
    c.said = { ...c.said, [cls]: Math.max(0, (c.said[cls] ?? 0) - mib) };
    // measured again with its next `holds`
    c.measured = Math.max(0, c.measured - mib);
  }

  /** `mib` of what it owes of a class is given. */
  private settle(c: Client, cls: MemoryClass, mib: number) {
    for (const o of c.owes) {
      if (o.class !== cls) continue;
      const n = Math.min(o.mib, mib);
      o.mib -= n;
      mib -= n;
    }
    c.owes = c.owes.filter((o) => o.mib > 0);
  }

  /** The connection closed. `mib`: what the process still holds by its file, or undefined when it is gone. */
  closed(link: number, mib: number | undefined, at: number): void {
    const c = this.clients.get(link);
    if (!c) return;
    this.clients.delete(link);
    this.waiting = this.waiting.filter((w) => w.link !== link);
    if (mib === undefined) this.byFile.delete(c.hello.pid);
    // a file may be behind what was lent a moment ago
    else this.byFile.set(c.hello.pid, Math.max(mib, this.count(c)));
    this.lend(at);
  }

  /** Lends what there is room for, the most pressing first, and asks back for the first that finds none. Nobody less
   * pressing goes past one that waits: it would never have its room. */
  lend(at: number): void {
    if (!this.open) return this.tell();
    for (;;) {
      const ask = this.waiting[0];
      if (!ask) return;
      const free = this.rules.budget() - this.total();
      if (free < ask.mib) {
        const coming = this.askBack(ask.class, ask.mib - free, at);
        if (coming || free < ask.least) return this.tell();
      }
      const mib = Math.min(ask.mib, free);
      this.waiting.shift();
      this.clients.get(ask.link)!.lent[ask.class] += mib;
      this.send(ask.link, { op: 'lent', id: ask.id, class: ask.class, mib, term: this.rules.term });
    }
  }

  private tell() {
    for (const w of this.waiting) {
      if (w.told) continue;
      w.told = true;
      this.send(w.link, { op: 'wait', id: w.id });
    }
  }

  /** Asks what is held for less pressing work back, the least pressing and the largest first, until what is on its way
   * covers `need`: whether any is. It stays in the book until it is given. */
  private askBack(cls: MemoryClass, need: number, at: number): boolean {
    let coming = false;
    const holders: { link: number; c: Client; class: MemoryClass; mib: number; late: boolean }[] = [];
    for (const [link, c] of this.clients) {
      // past its time: it may be stuck, so others are asked, and it once more
      const late = new Set(c.owes.filter((o) => o.until <= at).map((o) => o.class));
      c.owes = c.owes.filter((o) => o.until > at);
      for (const o of c.owes) {
        need -= o.mib;
        coming = true;
      }
      // of the window's, what the budget keeps for it is no room for others
      let counted = this.count(c) - c.owes.reduce((n, o) => n + o.mib, 0);
      for (const held of CLASSES.slice(rank(cls) + 1).reverse()) {
        const owed = c.owes.reduce((n, o) => n + (o.class === held ? o.mib : 0), 0);
        const mib = Math.min(counted, Math.max(c.lent[held], c.said[held] ?? 0) - owed);
        if (mib <= 0) continue;
        counted -= mib;
        holders.push({ link, c, class: held, mib, late: late.has(held) });
      }
    }
    holders.sort((a, b) => rank(b.class) - rank(a.class) || b.mib - a.mib);
    for (const h of holders) {
      if (need <= 0) break;
      const mib = Math.min(h.mib, need);
      need -= mib;
      h.c.owes.push({ class: h.class, mib, until: at + this.rules.patience });
      this.send(h.link, { op: 'give', class: h.class, mib, for: cls });
      // who takes less rather than wait does not wait for one that did not answer
      coming ||= !h.late;
    }
    return coming;
  }
}
