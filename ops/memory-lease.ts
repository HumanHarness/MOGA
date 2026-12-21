// Bind page reservations from the shared memory pool to render lifetimes.
import { Effect, Exit, Scope } from 'effect';
import type { PageKind } from './memory.ts';
import { takePages } from './memory-pool.ts';
export { NOW_RESERVE_GIB } from './memory.ts';
export { CLASSES, holdMemory, poolState, type MemoryClass } from './memory-pool.ts';

/** Up to `want` pages (or views) of `kind`: how many it may run, at least one, held until the scope closes. */
export const leasePages = (kind: PageKind, want: number, budget?: number): Effect.Effect<number, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.sync(() => takePages(kind, want, budget)),
    ({ releases }) => Effect.sync(() => releases.forEach((release) => release())),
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
