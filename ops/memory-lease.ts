// One pool of memory for everything that draws in this MOGA process: the headless Chromium pages of renders. The pool
// is the budget ops/memory.ts decides (the person's cap, else half the machine) less the Studio's own share, counted in
// MiB, an Effect Semaphore with a permit per MiB. Before, each job asked pagesFor for its share of the whole budget, so
// several running at once could each count on all of it.
// - A lease asks for up to `want` pages of a kind. The first is always granted, so every job goes on (it takes its
//   share when there is one, and none when the pool is spent); each one more only while the pool has its share then.
// - Leases are scoped (Effect.acquireRelease): what a job took goes back when it ends, fails or is stopped.
// - The pool follows the budget: a cap changed in Settings resizes it at the next lease.
// - The budget is the device's, shared by every MOGA process on it (#2102): the pool is the budget less what the other
//   processes say they hold (ops/memory-ledger.ts), and this process says what it holds each time that changes.
// - Work beside drawing borrows by priority class (docs/decisions/resources.md#classes, holdMemory): when the pool cannot
//   hold a borrowing, holdings of a lower class that said how to give back (an idle extension panel's process, `later`)
//   are asked to, the lowest class and the largest first; a `now` borrowing (what a person's hand waits on) is granted
//   from a small reserve past the pool rather than refused. A process borrows for the children it starts: their memory
//   is its own holding.
// Only this layer uses Effect: holdPages is the same lease for code outside it (an object with release).
import { Effect, Exit, Scope, Semaphore } from 'effect';
import { availableGiB, COST, memoryBudget, reserveGiB, UI_GIB, type PageKind } from './memory.ts';
import { holdingNow, othersMiB, reservedMiB } from './memory-ledger.ts';

const MIB_PER_GIB = 1024;
const mib = (gib: number) => Math.max(0, Math.round(gib * MIB_PER_GIB));

const localMiB = (budget: number) => Math.max(0, mib(budget - UI_GIB) - othersMiB());
let pool: { sem: Semaphore.Semaphore; total: number } | null = null;
/** The pool, sized to the budget now less what the device's other MOGA processes hold. */
function current(budget = memoryBudget()) {
  const total = Math.max(0, localMiB(budget) - reservedMiB());
  if (!pool) pool = { sem: Semaphore.makeUnsafe(total), total };
  else if (pool.total !== total) {
    Effect.runSync(pool.sem.resize(total));
    pool.total = total;
  }
  return pool;
}
/** Bytes held now, for Settings and the CLI (MiB). */
let held = 0;
/** `n` MiB more (or less) held, said to the device's other processes. */
const hold = (n: number) => holdingNow((held += n));

/** Takes `n` MiB if the pool has them now; the Effect answers whether it did. */
const tryTake = (sem: Semaphore.Semaphore, n: number) =>
  n === 0 ? Effect.succeed(true) : Effect.map(Semaphore.takeIfAvailable(sem, n), (ok) => (ok && hold(n), ok));

/** Priority classes, most pressing first (docs/decisions/resources.md#classes). */
export const CLASSES = ['now', 'ahead', 'asked', 'later', 'upkeep'] as const;
export type MemoryClass = (typeof CLASSES)[number];
const rank = (c: MemoryClass) => CLASSES.indexOf(c);
/** What `now` borrowings may take past the pool, in GiB: enough for a panel or two to open under a person's hand. */
export const NOW_RESERVE_GIB = 0.25;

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

/** `cost` GiB for work beside drawing (a proxy, a transcription: ops/proxy-jobs.ts; an extension panel's process),
 * which shares the pool with it and never borrows past either the cap or the device reserve, even for the first.
 * `class` says how pressing it is (default `asked`), and `giveBack` how it lets go when a more pressing borrowing needs
 * the room (it then calls the release it was given). Answers the release, or undefined when there is no room now:
 * lower classes that can give back have been asked to, so a later try may succeed. A `now` borrowing past the pool
 * takes from NOW_RESERVE_GIB instead. */
export function holdMemory(cost: number, o: { class?: MemoryClass; giveBack?: () => void } = {}): (() => void) | undefined {
  const cls = o.class ?? 'asked';
  const n = mib(cost);
  const { sem } = current();
  const free = availableGiB();
  const roomy = free === undefined || free >= reserveGiB() + cost;
  const fromPool = roomy && Effect.runSync(tryTake(sem, n));
  if (!fromPool) {
    askBack(cls, n);
    if (cls !== 'now' || beyond + n > mib(NOW_RESERVE_GIB)) return;
    beyond += n;
    hold(n);
  }
  const b: Borrowing = { cls, mib: n, giveBack: o.giveBack, asked: false };
  borrowings.add(b);
  return () => {
    if (!borrowings.delete(b)) return;
    hold(-n);
    if (fromPool) Effect.runSync(Semaphore.release(sem, n));
    else beyond -= n;
  };
}

/** Up to `want` pages (or views) of `kind`: how many it may run, at least one, held until the scope closes. */
export const leasePages = (kind: PageKind, want: number, budget?: number): Effect.Effect<number, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const { sem } = current(budget);
      const cost = COST[kind];
      let took = 0;
      // the first: its share, the engine's included, when there is one; granted either way
      const first = mib(cost.base + cost.each);
      if (yield* tryTake(sem, first)) took += first;
      let n = 1;
      for (; n < Math.max(1, want); n++) {
        if (!(yield* tryTake(sem, mib(cost.each)))) break;
        took += mib(cost.each);
      }
      return { n, took, sem };
    }),
    ({ took, sem }) =>
      Effect.sync(() => {
        hold(-took);
      }).pipe(Effect.andThen(took ? Semaphore.release(sem, took) : Effect.void)),
  ).pipe(Effect.map(({ n }) => n));

/** leasePages for code outside Effect: how many it may run, and `release` to give them back (once). */
export function holdPages(kind: PageKind, want: number, budget?: number): { n: number; release: () => void } {
  const scope = Effect.runSync(Scope.make());
  const n = Effect.runSync(Scope.provide(scope)(leasePages(kind, want, budget)));
  let done = false;
  return {
    n,
    release: () => {
      if (done) return;
      done = true;
      Effect.runSync(Scope.close(scope, Exit.void));
    },
  };
}

/** The pool and what is held of it, and what the device's other MOGA processes hold, in GiB. */
export const poolState = () => {
  const total = localMiB(memoryBudget());
  const gib = (m: number) => Math.round((m / MIB_PER_GIB) * 10) / 10;
  return { pool: gib(total), held: gib(held + reservedMiB()), others: gib(othersMiB()) };
};
