// One pool of memory for everything that draws in this MOGA process: the headless Chromium pages of renders and bakes,
// and on a Mac the capture views that bake the preview (ops/capture-mac.ts). The pool is the budget ops/memory.ts
// decides (the person's cap, else half the machine) less the Studio's own share, counted in MiB, an Effect Semaphore
// with a permit per MiB. Before, each of them asked pagesFor for its share of the whole budget, so a render, a bake and
// the capture running at once could each count on all of it (the capture alone took 2-10 GB beside the stage's 0.6-3.7).
// - A lease asks for up to `want` pages of a kind. The first is always granted, so every job goes on (it takes its
//   share when there is one, and none when the pool is spent); each one more only while the pool has its share then.
// - Leases are scoped (Effect.acquireRelease): what a job took goes back when it ends, fails or is stopped.
// - The pool follows the budget: a cap changed in Settings resizes it at the next lease.
// Only this layer uses Effect: holdPages is the same lease for code outside it (an object with release).
import { Effect, Exit, Scope, Semaphore } from 'effect';
import { availableGiB, COST, memoryBudget, reserveGiB, UI_GIB, type PageKind } from './memory.ts';

const MIB_PER_GIB = 1024;
const mib = (gib: number) => Math.max(0, Math.round(gib * MIB_PER_GIB));

let pool: { sem: Semaphore.Semaphore; total: number } | null = null;
/** The pool, sized to the budget now. */
function current(budget = memoryBudget()) {
  const total = mib(budget - UI_GIB);
  if (!pool) pool = { sem: Semaphore.makeUnsafe(total), total };
  else if (pool.total !== total) {
    Effect.runSync(pool.sem.resize(total));
    pool.total = total;
  }
  return pool;
}
/** Bytes held now, for Settings and the CLI (MiB). */
let held = 0;

/** Takes `n` MiB if the pool has them now; the Effect answers whether it did. */
const tryTake = (sem: Semaphore.Semaphore, n: number) =>
  n === 0 ? Effect.succeed(true) : Effect.map(Semaphore.takeIfAvailable(sem, n), (ok) => (ok && (held += n), ok));

/** A proxy's 4K decode surfaces and filters share the pool with drawing. Allow half a GiB (about 40 YUV420
 * frames at 4K) and never borrow past either the cap or the device reserve, even for the first proxy. */
export function holdProxyMemory(): (() => void) | undefined {
  const cost = 0.5;
  const free = availableGiB();
  if (free !== undefined && free < reserveGiB() + cost) return;
  const { sem } = current();
  const n = mib(cost);
  if (!Effect.runSync(tryTake(sem, n))) return;
  return () => {
    held -= n;
    Effect.runSync(Semaphore.release(sem, n));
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
        held -= took;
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

/** The pool and what is held of it, in GiB. */
export const poolState = () => {
  const total = pool?.total ?? current().total;
  return { pool: Math.round((total / MIB_PER_GIB) * 10) / 10, held: Math.round((held / MIB_PER_GIB) * 10) / 10 };
};
