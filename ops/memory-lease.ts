// Bind page reservations from the shared memory pool to render lifetimes.
import { Effect, Schedule, type Scope } from 'effect';
import { coded, errorCode } from '../core/error-code.ts';
import type { PageKind } from './memory.ts';
import { takePages } from './memory-pool.ts';
import { RenderError } from './render-jobs.ts';
export { NOW_RESERVE_GIB } from './memory.ts';
export { CLASSES, holdMemory, poolState, type MemoryClass } from './memory-pool.ts';

// Retry outside acquireRelease. No permit or child survives a failed attempt,
// and interruption can end the wait between attempts. Allow five seconds.
export const pageRetry = { schedule: Schedule.spaced(100), times: 50, while: (e: RenderError) => e.code === 'media/memory' };

export const leasePages = (kind: PageKind, want: number, budget?: number): Effect.Effect<number, RenderError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.try({ try: () => holdPages(kind, want, budget), catch: (e) => new RenderError({ ...errorCode(e), message: String(e) }) }),
    (lease) => Effect.sync(lease.release),
  ).pipe(
    Effect.retry(pageRetry),
    Effect.map(({ n }) => n),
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
