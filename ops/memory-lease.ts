// Bind page reservations from the shared memory pool to render lifetimes.
import { Effect, type Scope } from 'effect';
import { coded, errorCode } from '../core/error-code.ts';
import { COST, type PageKind } from './memory.ts';
import { tryFor, wantMemory, type Need } from './memory-ledger.ts';
import { askForRoom, needOf, nextTry, takePages } from './memory-pool.ts';
import { RenderError } from './render-jobs.ts';
export { NOW_RESERVE_GIB } from './memory.ts';
export {
  CLASSES,
  holdMemory,
  holdMemorySoon,
  keepForLater,
  memoryInUse,
  nextTry,
  poolState,
  unanswered,
  whenAnswered,
  type MemoryClass,
} from './memory-pool.ts';

// Retry outside acquireRelease. No permit or child survives a failed attempt,
// and interruption can end the wait between attempts. Allow five seconds.
const pageRetry = { times: 50, while: (e: RenderError) => e.code === 'media/memory' };

/** Tries `take` again while there is no memory for the `gib` it needs. From its first refusal it has its place in the
 * device's queue, which what it borrows inside `turn` goes by, and the device's other processes let go of what they keep
 * only for later. */
export const retryForMemory = <A, R>(
  gib: number,
  take: (turn: <T>(borrow: () => T) => T) => Effect.Effect<A, RenderError, R>,
): Effect.Effect<A, RenderError, R> =>
  Effect.suspend(() => {
    let need: Need | undefined;
    let enough: (() => void) | undefined;
    return Effect.suspend(() => take((borrow) => (need ? tryFor(need, borrow) : borrow()))).pipe(
      Effect.tapError((e) =>
        Effect.promise(async (signal) => {
          if (e.code !== 'media/memory') return;
          enough ??= wantMemory((need = needOf(gib)));
          await nextTry(100, signal).catch(() => {});
        }),
      ),
      Effect.retry(pageRetry),
      Effect.ensuring(Effect.sync(() => enough?.())),
    );
  });

/** What a lease of pages needs at least, in GiB: its first. */
export const firstPageGiB = (kind: PageKind) => COST[kind].base + COST[kind].each;

/** Before a job that draws with `want` pages at once, and `beside` GiB next to them, counts what it gets: a full preview
 * cache leaves only the one page past the pool, and the whole job would then draw with one. */
export const roomForPages = (kind: PageKind, want: number, beside = 0): Effect.Effect<void> =>
  want > 1 ? Effect.promise((signal) => askForRoom(beside + COST[kind].base + want * COST[kind].each, signal).catch(() => {})) : Effect.void;

export const leasePages = (kind: PageKind, want: number, budget?: number): Effect.Effect<number, RenderError, Scope.Scope> =>
  Effect.andThen(
    roomForPages(kind, want),
    retryForMemory(firstPageGiB(kind), (turn) =>
      Effect.acquireRelease(
        Effect.try({ try: () => turn(() => holdPages(kind, want, budget)), catch: (e) => new RenderError({ ...errorCode(e), message: String(e) }) }),
        (lease) => Effect.sync(lease.release),
      ),
    ),
  ).pipe(Effect.map(({ n }) => n));

/** holdPages, waiting its turn as leasePages does. */
export const holdPagesSoon = (kind: PageKind, want: number, budget?: number) =>
  Effect.runPromise(
    retryForMemory(firstPageGiB(kind), (turn) =>
      Effect.try({ try: () => turn(() => holdPages(kind, want, budget)), catch: (e) => new RenderError({ ...errorCode(e), message: String(e) }) }),
    ),
  );

/** A synchronous caller cannot queue. Return any resources it owns before retrying. */
export function holdPages(kind: PageKind, want: number, budget?: number) {
  const lease = takePages(kind, want, budget);
  if (!lease) throw coded('media/memory', {}, 'Not enough memory for another page. Retry after another job finishes.');
  let done = false;
  return {
    n: lease.n,
    emergency: lease.emergency,
    release() {
      if (done) return;
      done = true;
      for (const release of lease.releases) release();
    },
  };
}
