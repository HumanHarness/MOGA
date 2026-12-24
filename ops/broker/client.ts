// This process as a client of the broker (docs/decisions/frame-supply.md#broker). What borrows memory here does it in one
// synchronous step and tries again when refused (ops/memory-pool.ts), so an ask is made in that step and answered a
// moment later, as credit the next try finds; `answer` waits for the broker's next word. With no broker the pool keeps to the account in files, and goes on looking for one.
import fs from 'node:fs';
import path from 'node:path';
import type { Socket } from 'node:net';
import { home } from '../home.ts';
import type { MemoryClass } from '../memory-classes.ts';
import { SPEAKS, type FromBroker, type FromClient, type Held } from './messages.ts';

/** How often a process without a broker looks for one. */
const LOOK_MS = 250;
/** How long an ask stands, and what it was lent is kept, after the caller last tried: past its next try. */
const KEPT_MS = 3000;
/** A broker answers in under a millisecond. One silent for this long is stuck: this process goes on without it, and looks
 * for one again after a while. */
const STUCK_MS = 2000;
const AGAIN_MS = 30_000;

type Ask = { id: number; class: MemoryClass; mib: number; least: number; since: number; waits: boolean; until: number };
type Credit = { class: MemoryClass; mib: number; until: number; unclaim: () => void };

export type Hooks = {
  /** what this process holds now, by class */
  holds(): Held;
  /** asked to give back `mib` of a class */
  give(cls: MemoryClass, mib: number): void;
  /** says in the files that `mib` is held, for those that know only the files; answers how to take it back */
  claim(mib: number): () => void;
};

export class Client {
  private hooks: Hooks;
  private socket: Socket | undefined;
  private welcome = false;
  private lookedAt = -Infinity;
  private ids = 0;
  private asks = new Map<string, Ask>();
  private credit: Credit[] = [];
  /** given back in this turn: what is taken again in the same one never left */
  private loose: { class: MemoryClass; mib: number }[] = [];
  private waiters = new Set<() => void>();
  private listeners = new Set<() => void>();
  private sweep: NodeJS.Timeout | undefined;
  private saying = false;

  constructor(hooks: Hooks) {
    this.hooks = hooks;
  }

  /** Whether a broker lends to this process now. Looks for one when there is none, for a later call. */
  on(): boolean {
    const at = performance.now();
    if ([...this.asks.values()].some((a) => !a.waits && at - a.since > STUCK_MS)) {
      this.close();
      this.lookedAt = at + AGAIN_MS;
    }
    if (!this.socket && at - this.lookedAt >= LOOK_MS) this.look();
    return this.welcome;
  }

  /** What there is for `mib` of a class, or down to `least`: how much, and how its claim in the files is taken back. Else
   * an ask for it stands, and how long the broker has said to wait is answered, in ms; 0 while it has not answered. */
  take(cls: MemoryClass, mib: number, least = mib): { mib: number; unclaim: () => void } | number {
    const at = performance.now();
    const again = this.loose.find((l) => l.mib >= least);
    if (again) {
      const got = Math.min(again.mib, mib);
      if (!(again.mib -= got)) this.loose.splice(this.loose.indexOf(again), 1);
      if (again.class !== cls) this.say({ op: 'moved', from: again.class, to: cls, mib: got });
      return { mib: got, unclaim: this.hooks.claim(got) };
    }
    const own = this.credit.find((c) => c.class === cls && c.mib >= least && c.mib <= mib);
    if (own) {
      this.credit.splice(this.credit.indexOf(own), 1);
      return { mib: own.mib, unclaim: own.unclaim };
    }
    const key = `${cls} ${mib} ${least}`;
    let ask = this.asks.get(key);
    if (!ask) {
      ask = { id: ++this.ids, class: cls, mib, least, since: at, waits: false, until: 0 };
      this.asks.set(key, ask);
      this.say({ op: 'ask', id: ask.id, class: cls, mib, ...(least < mib ? { least } : {}) });
    }
    ask.until = at + KEPT_MS;
    this.sweeps();
    return ask.waits ? Math.max(1, at - ask.since) : 0;
  }

  /** Returned by its holder. */
  back(cls: MemoryClass, mib: number): void {
    if (!this.welcome || mib <= 0) return;
    this.loose.push({ class: cls, mib });
    if (this.loose.length === 1)
      queueMicrotask(() => {
        for (const l of this.loose.splice(0)) this.say({ op: 'back', class: l.class, mib: l.mib });
      });
  }

  moved(from: MemoryClass, to: MemoryClass, mib: number): void {
    if (this.welcome && mib > 0) this.say({ op: 'moved', from, to, mib });
  }

  /** Says what is held, once for all that changes in one turn. */
  changed(): void {
    if (!this.welcome || this.saying) return;
    this.saying = true;
    queueMicrotask(() => {
      this.saying = false;
      this.say({ op: 'holds', holds: this.holds() });
    });
  }

  /** Waits for the broker's next word, at most `ms`. */
  answer(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const over = (then: () => void) => () => {
        clearTimeout(timer);
        this.waiters.delete(end);
        signal?.removeEventListener('abort', stop);
        then();
      };
      const end = over(resolve);
      const stop = over(() => reject(signal!.reason));
      const timer = setTimeout(end, ms);
      this.waiters.add(end);
      signal?.addEventListener('abort', stop, { once: true });
    });
  }

  /** Calls `heard` at every word of the broker: room was lent, or the broker is gone. */
  onAnswer(heard: () => void): () => void {
    this.listeners.add(heard);
    return () => void this.listeners.delete(heard);
  }

  close(): void {
    this.socket?.destroy();
    this.lost();
  }

  private word() {
    for (const w of this.waiters) w();
    for (const l of this.listeners) l();
  }

  /** With what was lent and is not taken yet. */
  private holds(): Held {
    const holds = { ...this.hooks.holds() };
    for (const c of this.credit) holds[c.class] = (holds[c.class] ?? 0) + c.mib;
    return holds;
  }

  private say(m: FromClient) {
    this.socket?.write(JSON.stringify(m) + '\n');
  }

  private look() {
    this.lookedAt = performance.now();
    let channel: string;
    try {
      channel = (JSON.parse(fs.readFileSync(path.join(home(), 'serve', 'broker.json'), 'utf8')) as { channel: string }).channel;
    } catch {
      return; // no broker was ever here
    }
    const { connect } = process.getBuiltinModule('node:net');
    const socket = (this.socket = connect(channel));
    // it keeps no process alive
    socket.unref();
    socket.setEncoding('utf8');
    let rest = '';
    const mine = () => this.socket === socket;
    socket.on('connect', () => {
      if (!mine()) return;
      this.say({
        op: 'hello',
        speaks: SPEAKS,
        pid: process.pid,
        parent: process.ppid,
        role: 'node',
        least: 0,
        most: Number.MAX_SAFE_INTEGER,
        holds: this.holds(),
      });
    });
    socket.on('data', (d: string) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop()!;
      for (const line of lines) if (mine() && line) this.heard(JSON.parse(line) as FromBroker);
    });
    socket.on('error', () => {}); // its close follows
    socket.on('close', () => mine() && this.lost());
  }

  private heard(m: FromBroker) {
    switch (m.op) {
      case 'welcome':
        this.welcome = true;
        // what was taken by the files since it said hello
        this.changed();
        break;
      case 'lent': {
        const [key, ask] = [...this.asks].find(([, a]) => a.id === m.id) ?? [];
        // given up meanwhile
        if (!key || !ask) return this.say({ op: 'back', class: m.class, mib: m.mib });
        this.asks.delete(key);
        this.credit.push({ class: ask.class, mib: m.mib, until: performance.now() + KEPT_MS, unclaim: this.hooks.claim(m.mib) });
        this.sweeps();
        break;
      }
      case 'wait':
      case 'never':
        for (const a of this.asks.values()) if (a.id === m.id) a.waits = true;
        break;
      case 'give':
        return this.hooks.give(m.class, m.mib);
      default:
        return;
    }
    this.word();
  }

  /** The broker is gone: what is held stays held, by the files, and is said to the next one. */
  private lost() {
    this.socket = undefined;
    this.welcome = false;
    this.asks.clear();
    this.loose = [];
    for (const c of this.credit.splice(0)) c.unclaim();
    clearInterval(this.sweep);
    this.sweep = undefined;
    this.word();
  }

  /** Gives up asks and credit whose caller does not come back. */
  private sweeps() {
    this.sweep ??= setInterval(() => {
      const at = performance.now();
      for (const [key, a] of this.asks) {
        if (a.until > at) continue;
        this.asks.delete(key);
        this.say({ op: 'drop', id: a.id });
      }
      for (const c of this.credit.filter((x) => x.until <= at)) {
        this.credit.splice(this.credit.indexOf(c), 1);
        c.unclaim();
        this.say({ op: 'back', class: c.class, mib: c.mib });
      }
      if (this.asks.size || this.credit.length) return;
      clearInterval(this.sweep);
      this.sweep = undefined;
    }, KEPT_MS / 3).unref();
  }
}
