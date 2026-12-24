// The device's cores as MOGA's heavy work shares them (#2103, docs/decisions/resources.md#cores): an export's software
// encoder, a transcription, the jobs' decoders. Each took as many threads as it liked: libx264 1.5 a core, so on
// BEAR-PC (16 threads) an export's encoder ran about 6.5 cores' worth on 24 threads, and a transcription beside it (4
// threads, below normal priority, as the encoder now is too) fell from 3.7 cores to 2.4 and took twice as long. Priority
// cannot settle two jobs of one class: the system splits the cores by runnable threads. So the threads are counted.
// - What is kept: an eighth of the cores, at least two, stay with the drawing thread, the Studio and the system.
// - A share: the rest split over the two places heavy work runs in at once (ops/proxy-jobs.ts), so a job started
//   alone still leaves the next one its share; a job takes at most its share and at most what is free.
// - Across the device: each process says the threads its heavy work runs on in its holding in the MOGA home
//   (ops/memory-ledger.ts `cores`), and what is free is what the others leave.
// A job's threads are set as it starts (an encoder's, a speech model's), so a share is taken once and held until the
// job ends; nothing here moves a running job's threads.
import os from 'node:os';
import { coresNow, othersCores } from './memory-ledger.ts';

/** Places heavy work runs in at once (ops/proxy-jobs.ts admits two). */
export const PLACES = 2;

/** The computer's threads. */
export const cpus = (): number => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);

/** Threads kept for the drawing thread, the Studio and the system, whatever heavy work runs: an eighth, at least two. */
export const keptCores = (n = cpus()): number => Math.max(2, Math.ceil(n / 8));

/** One heavy job's share of the threads: what is not kept, over the places. */
export const shareOf = (n = cpus()): number => Math.max(1, Math.floor((n - keptCores(n)) / PLACES));

let held = 0;

/** Threads free for heavy work now: what is not kept, held here or held by the device's other processes. */
export const freeCores = (n = cpus()): number => Math.max(0, n - keptCores(n) - held - othersCores());

/** What this process's heavy work runs on now. */
export const heldCores = (): number => held;

/** Takes threads for a heavy job: at most `want`, its share and what this process and the device's others leave, and
 * always one, so the job goes on. Give them back when the job ends (`release`, once). */
export function holdCores(want: number, n = cpus()): { n: number; release: () => void } {
  const got = Math.max(1, Math.min(Math.floor(want), shareOf(n), freeCores(n)));
  held += got;
  coresNow(held);
  let given = false;
  return {
    n: got,
    release: () => {
      if (given) return;
      given = true;
      held -= got;
      coresNow(held);
    },
  };
}
