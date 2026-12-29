// Files written in the tab that something made straight in browser storage counts on (made-in-storage.ts): the mirror
// takes the first there in its own time (store.ts), and a tab that ends in between leaves the second without them.
import type { Changes } from './acknowledge.ts';
import { local, mirror } from './store.ts';

/** Runs `write`, which writes files in the tab, and resolves once browser storage holds every one of them. `kept` is false
 * when storage did not take one, or `signal` ended the wait. With no storage this visit there is nothing to wait for. */
export async function keptInStorage<A>(write: () => A, signal: AbortSignal): Promise<{ result: A; kept: boolean }> {
  const changes: Changes = new Map();
  const done = mirror.capture(changes);
  let result: A;
  try {
    result = write();
  } finally {
    done();
  }
  return { result, kept: !!local.memory || (await mirror.confirm(changes, signal)) };
}
