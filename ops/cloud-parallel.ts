// Many transfers to and from the Hub at once (DP16, decision 0011): opening, pulling and sharing a project fetch its
// files together, a save sends its chunks together. Each transfer is a fiber: the first failure interrupts the ones
// still running (their request is aborted, so it frees its bytes and the line at once) and starts none after it, and
// the caller's signal (the person cancelling an open) interrupts every one. Before this the transfers in flight ran on
// after a failure or a cancel, holding the byte budget and the bandwidth.
import { Effect, Schedule, Semaphore } from 'effect';
import { coded } from '../core/error-code.ts';
import { orgClosed } from './hub.ts';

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
  const bytes = Number.isFinite(budget) ? permits(budget) : null;
  const one = (x: T) => {
    const run = Effect.tryPromise({ try: (stop) => work(x, stop), catch: (e) => e });
    return bytes ? bytes.withPermits(Math.max(0, Math.min(size(x), budget)))(run) : run;
  };
  await Effect.runPromise(Effect.forEach(items, one, { concurrency: Math.max(1, n), discard: true }), signal ? { signal } : undefined).catch((e) => {
    throw signal?.aborted ? new Error('cancelled') : e;
  });
}

/** One permit per byte of a transfer budget, for inParallel's list. */
const permits = (budget: number) => Semaphore.makeUnsafe(budget);

/** The same bound as inParallel's for transfers asked for one by one rather than as a list (live sync asks for each
 * file it lacks as it hears of it, ops/live-copy.ts fetch): `run(size, work)` waits until `budget` has room for size,
 * counted as at least budget / n() so that no more than n() run at once (one larger than the budget runs alone), then
 * runs work. Before, a copy joining a project started a download of every file at once (234 at once for a 485-file
 * project), each held whole in memory once its chunks were in. A download now holds one chunk at a time (cloud-fetch.ts
 * inMemory), and that is the size it asks for. Turns are taken in the order they were asked: one that
 * does not fit yet holds back every one asked after it until it runs. Effect's semaphore lets a later, smaller one
 * overtake it, so while several live copies kept fetching small files a large one could wait for ever. halted: the asker
 * stopped while this waited its turn (a live copy stopped: what it fetched would be thrown away), so work is not
 * started and the turn goes to the next. */
export function gate(budget: number, n: () => number) {
  let free = budget;
  const line: { need: number; go: () => void }[] = [];
  /** Starts the waiters at the head of the line while they fit; the first that does not stops the line. */
  const next = () => {
    while (line.length && line[0]!.need <= free) {
      const w = line.shift()!;
      free -= w.need;
      w.go();
    }
  };
  return async <A>(size: number, work: () => Promise<A>, halted?: () => boolean): Promise<A> => {
    const need = Math.min(budget, Math.max(Math.ceil(budget / Math.max(1, n())), size));
    if (!line.length && need <= free) free -= need;
    else await new Promise<void>((go) => line.push({ need, go }));
    try {
      if (halted?.()) throw new Error('stopped');
      return await work();
    } finally {
      free += need;
      next();
    }
  };
}

/** How many files a project opens with at once. Opening the 224-file sample (12.4 MB) took 7.7 s at 6, 4.6 s at 12,
 * 2.5 s at 24, 1.7 s at 48 and 2.4 s at 96; with 150 ms more latency 12.2 s at 6, 2.8 s at 48. A setting, so a
 * benchmark can try others. */
export const openTuning = { atOnce: 48, upAtOnce: 8, budget: 256 * 1024 * 1024 };

/** Every live copy's downloads in this process (ops/live-sync.ts hubMedia), held to an open's numbers: as many at once,
 * and as many bytes in memory at once, as opening a project takes. A file's bytes in memory are those of the chunk it
 * is on (cloud-fetch.ts inMemory, at most 32 MiB), not the whole file it once was: a 2 GB video takes the room of a
 * 32 MiB one, so a few large files come side by side (eight at most within 256 MiB) where one ran alone, and none waits
 * for the budget to empty. The bytes it writes to disk are not counted: they are the file's own place. */
export const liveDownloads = gate(openTuning.budget, () => openTuning.atOnce);

/** How long a request to the Hub may take before it is given up (a small JSON call, and one chunk sent: 4 MiB on a
 * slow line), and the first wait before a retry. Tests shorten them. */
export const hubTime = { callMs: 60_000, chunkMs: 300_000, retryMs: 600 };

/** The Hub refused a chunk, a file's reservation or a save for a full space (413): coded with the space's numbers (an
 * older Hub's chunk refusal has none), so the Studio says it in its language with them (error-words.ts). An organization
 * that keeps nothing new is refused the same way and is not full (orgClosed). */
export const spaceFull = (message: string, b: { used?: number; quota?: number | null; need?: number; closed?: unknown } = {}) =>
  Object.assign(orgClosed(message, b) ?? coded('cloud/full', { used: b.used, quota: b.quota ?? undefined }, message), {
    status: 413,
    full: { used: b.used, quota: b.quota, need: b.need },
  });

/** A chunk upload that failed in a way worth trying again: the network, a timeout, a busy or broken server. */
export class Transient extends Error {}
/** Up to three more tries, about 600 ms, 1.2 s, 2.4 s apart (with jitter), for what is Transient; anything else fails
 * at once. */
export function withRetry<A>(attempt: (signal: AbortSignal) => Promise<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: attempt, catch: (e) => e }).pipe(
    Effect.retry({ schedule: Schedule.jittered(Schedule.exponential(hubTime.retryMs)), times: 3, while: (e) => e instanceof Transient }),
  );
}
