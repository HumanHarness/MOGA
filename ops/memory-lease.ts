// Bind page reservations from the shared memory pool to render lifetimes.
import { Effect, Schedule, type Scope } from 'effect';
import { coded, errorCode } from '../core/error-code.ts';
import type { PageKind } from './memory.ts';
import { wantMemory } from './memory-ledger.ts';
import { takePages } from './memory-pool.ts';
import { RenderError } from './render-jobs.ts';
export { NOW_RESERVE_GIB } from './memory.ts';
export { CLASSES, holdMemory, keepForLater, poolState, type MemoryClass } from './memory-pool.ts';

// Retry outside acquireRelease. No permit or child survives a failed attempt,
// and interruption can end the wait between attempts. Allow five seconds.
const pageRetry = { schedule: Schedule.spaced(100), times: 50, while: (e: RenderError) => e.code === 'media/memory' };

/** Tries `take` again while there is no memory for it. The device's other processes are told meanwhile, so what they
 * keep only for later goes. */
export const retryForMemory = <A, R>(take: Effect.Effect<A, RenderError, R>): Effect.Effect<A, RenderError, R> =>
  Effect.suspend(() => {
    let enough: (() => void) | undefined;
    return take.pipe(
      Effect.tapError((e) =>
        Effect.sync(() => {
          if (e.code === 'media/memory') enough ??= wantMemory();
        }),
      ),
      Effect.retry(pageRetry),
      Effect.ensuring(Effect.sync(() => enough?.())),
    );
  });

export const leasePages = (kind: PageKind, want: number, budget?: number): Effect.Effect<number, RenderError, Scope.Scope> =>
  retryForMemory(
    Effect.acquireRelease(
      Effect.try({ try: () => holdPages(kind, want, budget), catch: (e) => new RenderError({ ...errorCode(e), message: String(e) }) }),
      (lease) => Effect.sync(lease.release),
    ),
  ).pipe(Effect.map(({ n }) => n));

/** holdPages, waiting its turn as leasePages does. */
export const holdPagesSoon = (kind: PageKind, want: number, budget?: number) =>
  Effect.runPromise(
    retryForMemory(Effect.try({ try: () => holdPages(kind, want, budget), catch: (e) => new RenderError({ ...errorCode(e), message: String(e) }) })),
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
