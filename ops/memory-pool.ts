// One pool of memory for everything that draws in this MOGA process: the headless Chromium pages of renders. The pool
// is the budget ops/memory.ts decides (the person's cap, else half the machine) less the Studio's own share, counted in
// MiB, with a synchronous check and claim per borrowing. Before, each job asked pagesFor for its share of the whole budget, so
// several running at once could each count on all of it.
// - A lease asks for up to `want` pages of a kind. One emergency first page per account keeps work moving.
//   Every further page needs an ordinary permit.
// - Leases are scoped (Effect.acquireRelease): what a job took goes back when it ends, fails or is stopped.
// - The pool follows the budget: a cap changed in Settings resizes it at the next lease.
// - The budget is the device's, shared by every MOGA process on it (#2102): the pool is the budget less what the other
//   processes say they hold (ops/memory-ledger.ts), and this process says what it holds each time that changes.
// - Work beside drawing borrows by priority class (docs/decisions/resources.md#classes, holdMemory): when the pool cannot
//   hold a borrowing, holdings of a lower class that said how to give back (an idle extension panel's process, `later`)
//   are asked to, the lowest class and the largest first; a `now` borrowing (what a person's hand waits on) is granted
//   from a small reserve past the pool rather than refused. A process borrows for the children it starts: their memory
//   is its own holding.
import { COST, deviceShort, MIB_PER_GIB, NOW_RESERVE_GIB, memoryBudget, UI_GIB, type PageKind } from './memory.ts';
import { CLASSES, type MemoryClass } from './memory-classes.ts';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from './broker/client.ts';
import {
  claimMiB,
  countedMiB,
  grantedMiB,
  holding,
  holdingNow,
  others,
  othersMiB,
  reserveChild,
  reservedMiB,
  reservePlace,
  aheadMiB,
  type Need,
  wantBriefly,
  wantMemory,
  WINDOW,
} from './memory-ledger.ts';

const mib = (gib: number) => Math.max(0, Math.round(gib * MIB_PER_GIB));

let held = 0;
/** The same by class, for the broker. */
const byClass: Record<MemoryClass, number> = { now: 0, ahead: 0, asked: 0, later: 0, upkeep: 0 };
function hold(n: number, cls: MemoryClass) {
  byClass[cls] += n;
  holdingNow((held += n));
}

const poolMiB = () => mib(memoryBudget() - UI_GIB);
/** The device's account while a serve runs (docs/decisions/frame-supply.md#broker): what is taken here is asked of it,
 * and what it lends is held once the claims in files leave room for it too: a process without the broker takes by them
 * alone (claimMiB). */
const broker = new Client({
  // a page past the pool kept for later is in no class but the reservations
  holds: () => Object.fromEntries(CLASSES.map((c) => [c, Math.max(0, byClass[c] + (c === 'asked' ? reservedMiB() : 0))])),
  give: (cls, need) => giveBack((c) => c === cls, need),
  claim: (n, kept) => claimMiB(n, poolMiB() - held - reservedMiB() - kept),
});
holding.changed = () => broker.changed();
/** How the last thing refused stood with the broker: 0 while it has not answered, else for how many ms it has said to
 * wait. Undefined when no broker was asked. */
let standing: number | undefined;
/** Whether the last borrowing refused was only asked for: the answer is on its way, and the next try finds it. */
export const unanswered = () => standing === 0;
/** Waits `ms` before another try, or less when the broker says something first. */
export const nextTry = (ms: number, signal?: AbortSignal): Promise<void> => broker.answer(ms, signal);
/** Calls `heard` whenever the broker has said something: a try refused before may succeed. */
export const whenAnswered = (heard: () => void) => broker.onAnswer(heard);

/** Says that this process waits for memory, until the function it answers is called. The broker knows by itself; without
 * one, or when it dies meanwhile, a file says it, with the place `need` has in the queue. */
export function waiting(need?: Need): () => void {
  let enough: (() => void) | undefined;
  const say = () => {
    if (!broker.on()) enough ??= wantMemory(need);
    else {
      enough?.();
      enough = undefined;
    }
  };
  say();
  const deaf = broker.onAnswer(say);
  return () => {
    deaf();
    enough?.();
  };
}

/** `n` MiB from the broker, or down to `least`. */
function borrow(n: number, cls: MemoryClass, least = n) {
  const got = broker.take(cls, n, least);
  if (typeof got === 'number') return void (standing = got);
  return taken(got.mib, cls, got.unclaim);
}
function taken(n: number, cls: MemoryClass, unclaim: () => void) {
  hold(n, cls);
  const release = () => {
    unclaim();
    hold(-n, cls);
  };
  return Object.assign(release, { mib: n });
}

/** Check the local balance synchronously, then validate the claim against a fresh device snapshot.
 * No permit is held while waiting for a peer. The reserve is accounted for separately. Who waits for memory comes
 * first: a borrowing after them in the queue leaves them their room (aheadMiB; the broker keeps its own queue).
 * `now`: for a caller that cannot come back for the broker's answer. It takes by the files, and the broker is told.
 * `quiet`: for one that asks nobody for room. It claims only what is free already. */
function tryTake(n: number, cls: MemoryClass, budget = memoryBudget(), { now = false, quiet = false } = {}) {
  standing = undefined;
  if (n === 0) return () => {};
  if (broker.on() && !now) return borrow(n, cls);
  const pool = mib(budget - UI_GIB);
  const room = pool - held - reservedMiB() - broker.kept();
  if (n + countedMiB(others()) + aheadMiB(rank(cls), pool) > room) return;
  // the window makes room for a claim it sees, before the claim is settled
  if (quiet && n + (grantedMiB() ?? Infinity) > room) return;
  const withdraw = claimMiB(n, room);
  if (!withdraw) return;
  return taken(n, cls, withdraw);
}

/** What the Studio's window makes room for while another process waits (engine/src/memory/device/admission.rs LANDING):
 * waiting for more is waiting for nothing. */
const landingMiB = () => Math.min(2048, mib(memoryBudget()) / 4);
const ROOM_MS = 1500;
/** Waits a moment for `cost` GiB, or as much of it as the window gives back, before a job that decides once how many
 * pages it draws with. It takes nothing and refuses nothing: a job goes on with what there is. */
export async function askForRoom(cost: number, signal?: AbortSignal): Promise<void> {
  // it has what others keep for later given back itself
  if (broker.on()) return;
  const need = Math.min(mib(cost), landingMiB());
  // only for what another process holds for later: a job's own memory comes back when that job ends
  const short = () => {
    const granted = grantedMiB();
    // The window giving its frames back is what moves the account: look again rather than take it for done.
    if (granted === undefined) return true;
    return mib(memoryBudget() - UI_GIB) - held - reservedMiB() - granted < need && granted > countedMiB(others());
  };
  if (!short()) return;
  const until = Date.now() + ROOM_MS;
  const enough = wantMemory();
  try {
    while (short() && Date.now() < until) await sleep(50, undefined, { signal });
  } finally {
    enough();
  }
}

export { CLASSES, type MemoryClass };
const rank = (c: MemoryClass) => CLASSES.indexOf(c);
/** A place in the queue for `cost` GiB, as wantMemory takes it. */
export const needOf = (cost: number, cls: MemoryClass = 'asked'): Need => ({ rank: rank(cls), mib: mib(cost), since: Date.now() });
type Borrowing = { cls: MemoryClass; mib: number; giveBack?: () => void; asked: boolean };
const borrowings = new Set<Borrowing>();
/** MiB `now` borrowings hold past the pool. */
let beyond = 0;

/** Asks holdings of a class below `cls` that can give back to, the lowest class and the largest first, until what they
 * hold covers `need` MiB. Each is asked once; it gives back by calling its release, on its own time. */
const askBack = (cls: MemoryClass, need: number) => giveBack((c) => rank(c) > rank(cls), need);
function giveBack(from: (cls: MemoryClass) => boolean, need: number) {
  const lower = [...borrowings].filter((b) => b.giveBack && !b.asked && from(b.cls)).sort((a, b) => rank(b.cls) - rank(a.cls) || b.mib - a.mib);
  let coming = 0;
  for (const b of lower) {
    if (coming >= need) break;
    b.asked = true;
    coming += b.mib;
    queueMicrotask(b.giveBack!);
  }
}

/** Says that memory already held (a page kept for the next still) is only for later, and how it is given back. Answers
 * how to take that back, once it is in use again or gone. */
export function keepForLater(cost: number, giveBack: () => void): () => void {
  const b: Borrowing = { cls: 'later', mib: mib(cost), giveBack, asked: false };
  borrowings.add(b);
  const move = (from: MemoryClass, to: MemoryClass) => {
    byClass[from] -= b.mib;
    byClass[to] += b.mib;
    broker.changed();
  };
  move('asked', 'later');
  return () => {
    if (borrowings.delete(b)) move('later', 'asked');
  };
}

/** `cost` GiB for work beside drawing (a proxy, a transcription: ops/proxy-jobs.ts; an extension panel's process),
 * which shares the pool with it and never borrows past either the cap or the device reserve, even for the first.
 * `class` says how pressing it is (default `asked`), and `giveBack` how it lets go when a more pressing borrowing needs
 * the room (it then calls the release it was given). Answers the release, or undefined when there is no room now:
 * lower classes that can give back have been asked to, so a later try may succeed. A `now` borrowing past the pool
 * takes from NOW_RESERVE_GIB instead. A refusal also tells the device's other processes for a few seconds, so what they
 * keep for later is gone when the caller tries again; `ask: false` for a borrowing that has another way on, or is
 * itself only kept in case. `now` for a caller that takes it in this step or not at all: it cannot wait for the
 * broker's answer. */
export function holdMemory(cost: number, o: { class?: MemoryClass; giveBack?: () => void; ask?: boolean; now?: boolean } = {}): (() => void) | undefined {
  const cls = o.class ?? 'asked';
  const n = mib(cost);
  const quiet = cls === 'upkeep' || o.ask === false;
  standing = undefined;
  const fromPool = !deviceShort(cost) && tryTake(n, cls, undefined, { now: o.now, quiet });
  let emergency: (() => void) | undefined;
  if (!fromPool) {
    // the broker asks whoever holds the least pressing, here or elsewhere
    if (standing === undefined) askBack(cls, n);
    if (cls !== 'now' || beyond + n > mib(NOW_RESERVE_GIB)) {
      if (standing === undefined && !quiet) wantBriefly();
      return;
    }
    beyond += n;
    emergency = reserveChild(n);
  }
  const b: Borrowing = { cls, mib: n, giveBack: o.giveBack, asked: false };
  borrowings.add(b);
  return () => {
    if (!borrowings.delete(b)) return;
    if (fromPool) fromPool();
    else {
      emergency?.();
      beyond -= n;
    }
  };
}

/** holdMemory for one that does not try again by itself: waits for the broker's answer, not for room. */
export async function holdMemorySoon(cost: number, o: { class?: MemoryClass; giveBack?: () => void } = {}): Promise<(() => void) | undefined> {
  const until = Date.now() + ROOM_MS;
  for (;;) {
    const release = holdMemory(cost, o);
    if (release || !unanswered() || Date.now() >= until) return release;
    await nextTry(until - Date.now());
  }
}

export function takePages(kind: PageKind, want: number, budget?: number) {
  const cost = COST[kind];
  if (broker.on()) {
    const one = mib(cost.base + cost.each);
    const each = mib(cost.each);
    const most = budget === undefined ? Infinity : Math.floor((mib(budget - UI_GIB) - held - reservedMiB() - one) / each);
    const got = most >= 0 ? borrow(one + Math.min(most, Math.max(1, want) - 1) * each, 'asked', one) : void (standing = undefined);
    if (got) return { n: 1 + Math.floor((got.mib - one) / each), releases: [got], emergency: false };
    // the page past the pool is one: a job of several waits as long for more as one that asked the window itself
    if (standing !== undefined && (!standing || (want > 1 && standing < ROOM_MS))) return;
    const release = reservePlace('page', one);
    return release ? { n: 1, releases: [release], emergency: true } : undefined;
  }
  const releases: Array<() => void> = [];
  const first = tryTake(mib(cost.base + cost.each), 'asked', budget);
  if (!first) {
    askBack('asked', mib(cost.base + cost.each));
    const release = reservePlace('page', mib(cost.base + cost.each));
    return release ? { n: 1, releases: [release], emergency: true } : undefined;
  }
  releases.push(first);
  let n = 1;
  for (; n < Math.max(1, want); n++) {
    const release = tryTake(mib(cost.each), 'asked', budget);
    if (!release) break;
    releases.push(release);
  }
  return { n, releases, emergency: false };
}

/** The pool and what is held of it, and what the device's other MOGA processes hold, in GiB. */
export const poolState = () => {
  const total = Math.max(0, mib(memoryBudget() - UI_GIB) - othersMiB());
  const gib = (m: number) => Math.round((m / MIB_PER_GIB) * 10) / 10;
  return { pool: gib(total), held: gib(held + reservedMiB()), others: gib(othersMiB()) };
};

/** GiB every MOGA process on this device holds now, by what it is for: `preview` the Studio's windows, `engines` the
 * render engines (exports, baking), `rest` the other processes, this one with them. `spare`, a part of these, is kept
 * for later and given back when something needs it. Said by each process itself (memory-ledger.ts). */
export function memoryInUse() {
  const m = { preview: 0, engines: 0, rest: held + reservedMiB(), spare: 0 };
  for (const h of others()) {
    m[h.what === WINDOW ? 'preview' : h.what === 'engine' ? 'engines' : 'rest'] += h.mib;
    m.spare += h.later ?? 0;
  }
  const gib = (n: number) => Math.round((n / MIB_PER_GIB) * 10) / 10;
  return { preview: gib(m.preview), engines: gib(m.engines), rest: gib(m.rest), spare: gib(m.spare), total: gib(m.preview + m.engines + m.rest) };
}
