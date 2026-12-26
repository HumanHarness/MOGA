// A borrower of the device's memory that waits its turn, as work that starts ffmpeg does (ops/ffmpeg.ts reserveSoon).
import { holdMemory, needOf, nextTry, waiting } from '../ops/memory-pool.ts';
import { tryFor } from '../ops/memory-ledger.ts';

/** `gib` GiB once there is room, for at most five seconds. Answers how to give it back. */
export async function holdInTurn(gib: number, signal?: AbortSignal): Promise<() => void> {
  const take = () => holdMemory(gib, { ask: false });
  const first = take();
  if (first) return first;
  const until = Date.now() + 5000;
  const need = needOf(gib);
  const enough = waiting(need);
  try {
    while (Date.now() < until) {
      await nextTry(100, signal);
      const release = tryFor(need, take);
      if (release) return release;
    }
    throw new Error(`no ${gib} GiB in five seconds`);
  } finally {
    enough();
  }
}
