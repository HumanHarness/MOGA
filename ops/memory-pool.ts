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
import { availableGiB, COST, MIB_PER_GIB, NOW_RESERVE_GIB, memoryBudget, reserveGiB, UI_GIB, type PageKind } from './memory.ts';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  claimMiB,
  countedMiB,
  grantedMiB,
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
const hold = (n: number) => holdingNow((held += n));

/** Check the local balance synchronously, then validate the claim against a fresh device snapshot.
 * No permit is held while waiting for a peer. The reserve is accounted for separately. Who waits for memory comes
 * first: a borrowing after them in the queue leaves them their room (aheadMiB). */
function tryTake(n: number, cls: MemoryClass, budget = memoryBudget()) {
  if (n === 0) return () => {};
  const pool = mib(budget - UI_GIB);
  const room = pool - held - reservedMiB();
  if (n + countedMiB(others()) + aheadMiB(rank(cls), pool) > room) return;
  const withdraw = claimMiB(n, room);
  if (!withdraw) return;
  hold(n);
  return () => {
    withdraw();
    hold(-n);
  };
}

/** What the Studio's window makes room for while another process waits (engine/src/memory/device/admission.rs LANDING):
 * waiting for more is waiting for nothing. */
const landingMiB = () => Math.min(2048, mib(memoryBudget()) / 4);
const ROOM_MS = 1500;
/** Waits a moment for `cost` GiB, or as much of it as the window gives back, before a job that decides once how many
 * pages it draws with. It takes nothing and refuses nothing: a job goes on with what there is. */
export async function askForRoom(cost: number, signal?: AbortSignal): Promise<void> {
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

/** Priority classes, most pressing first (docs/decisions/resources.md#classes). */
export const CLASSES = ['now', 'ahead', 'asked', 'later', 'upkeep'] as const;
export type MemoryClass = (typeof CLASSES)[number];
const rank = (c: MemoryClass) => CLASSES.indexOf(c);
/** A place in the queue for `cost` GiB, as wantMemory takes it. */
export const needOf = (cost: number, cls: MemoryClass = 'asked'): Need => ({ rank: rank(cls), mib: mib(cost), since: Date.now() });
type Borrowing = { cls: MemoryClass; mib: number; giveBack?: () => void; asked: boolean };
const borrowings = new Set<Borrowing>();
/** MiB `now` borrowings hold past the pool. */
let beyond = 0;

/** Asks holdings of a class below `cls` that can give back to, the lowest class and the largest first, until what they
 * hold covers `need` MiB. Each is asked once; it gives back by calling its release, on its own time. */
function askBack(cls: MemoryClass, need: number) {
  const lower = [...borrowings].filter((b) => b.giveBack && !b.asked && rank(b.cls) > rank(cls)).sort((a, b) => rank(b.cls) - rank(a.cls) || b.mib - a.mib);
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
  return () => void borrowings.delete(b);
}

/** `cost` GiB for work beside drawing (a proxy, a transcription: ops/proxy-jobs.ts; an extension panel's process),
 * which shares the pool with it and never borrows past either the cap or the device reserve, even for the first.
 * `class` says how pressing it is (default `asked`), and `giveBack` how it lets go when a more pressing borrowing needs
 * the room (it then calls the release it was given). Answers the release, or undefined when there is no room now:
 * lower classes that can give back have been asked to, so a later try may succeed. A `now` borrowing past the pool
 * takes from NOW_RESERVE_GIB instead. A refusal also tells the device's other processes for a few seconds, so what they
 * keep for later is gone when the caller tries again; `ask: false` for a borrowing that has another way on, or is
 * itself only kept in case. */
export function holdMemory(cost: number, o: { class?: MemoryClass; giveBack?: () => void; ask?: boolean } = {}): (() => void) | undefined {
  const cls = o.class ?? 'asked';
  const n = mib(cost);
  const free = availableGiB();
  const roomy = free === undefined || free >= reserveGiB() + cost;
  const fromPool = roomy && tryTake(n, cls);
  let emergency: (() => void) | undefined;
  if (!fromPool) {
    askBack(cls, n);
    if (cls !== 'now' || beyond + n > mib(NOW_RESERVE_GIB)) {
      if (cls !== 'upkeep' && o.ask !== false) wantBriefly();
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

export function takePages(kind: PageKind, want: number, budget?: number) {
  const cost = COST[kind];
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
