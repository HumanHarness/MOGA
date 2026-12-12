// Many transfers to and from the Hub at once (DP16, decision 0011): opening, pulling and sharing a project fetch its
// files together, a save sends its chunks together. Each transfer is a fiber: the first failure interrupts the ones
// still running (their request is aborted, so it frees its bytes and the line at once) and starts none after it, and
// the caller's signal (the person cancelling an open) interrupts every one. Before this the transfers in flight ran on
// after a failure or a cancel, holding the byte budget and the bandwidth.
import { Effect, Schedule, Semaphore } from 'effect';

/**
 * Runs work on every item, at most n at a time and at most `budget` of their sizes at once (a few large files do not
 * all sit in memory together; one larger than the budget runs alone). The first failure, or `signal`, stops them all;
 * the failure is thrown. `work` gets a signal that aborts when its transfer is stopped: pass it to the request.
 */
export async function inParallel<T>(
  items: T[],
  n: number,
  work: (x: T, signal: AbortSignal) => Promise<void>,
  size: (x: T) => number = () => 0,
  budget = Infinity,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new Error('cancelled');
  if (!items.length) return;
  const bytes = Number.isFinite(budget) ? Semaphore.makeUnsafe(budget) : null;
  const one = (x: T) => {
    const run = Effect.tryPromise({ try: (stop) => work(x, stop), catch: (e) => e });
    return bytes ? bytes.withPermits(Math.max(0, Math.min(size(x), budget)))(run) : run;
  };
  await Effect.runPromise(Effect.forEach(items, one, { concurrency: Math.max(1, n), discard: true }), signal ? { signal } : undefined).catch((e) => {
    throw signal?.aborted ? new Error('cancelled') : e;
  });
}

/** How long a request to the Hub may take before it is given up (a small JSON call, and one chunk sent: 4 MiB on a
 * slow line), and the first wait before a retry. Tests shorten them. */
export const hubTime = { callMs: 60_000, chunkMs: 300_000, retryMs: 600 };

/** A chunk upload that failed in a way worth trying again: the network, a timeout, a busy or broken server. */
export class Transient extends Error {}
/** Up to three more tries, about 600 ms, 1.2 s, 2.4 s apart (with jitter), for what is Transient; anything else fails
 * at once. */
export function withRetry<A>(attempt: (signal: AbortSignal) => Promise<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: attempt, catch: (e) => e }).pipe(
    Effect.retry({ schedule: Schedule.jittered(Schedule.exponential(hubTime.retryMs)), times: 3, while: (e) => e instanceof Transient }),
  );
}
