// The file an export makes in the tab: a film or a sound, written to browser storage as it is encoded (store.ts
// writeInStorage), so the tab holds none of it however long it is (docs/decisions/web.md#export-memory).
import { roomFor, writeInStorage } from './store.ts';
import { say } from './words.ts';

/** Freed at once when storage is full, so that a film does not look through storage for each piece. */
const ROOM = 64 * 2 ** 20;
/** Storage has no room left, and nothing it could let go of. */
export class NoRoom extends Error {
  constructor() {
    super(say('web.export_no_room'));
  }
}
const full = (e: unknown) => (e as Error | null)?.name === 'QuotaExceededError';

/** Makes the file `out` with `make`, which writes its bytes at their places through `write` and waits for each. With
 * storage full, baked frames go to make room; with none left to go, the export ends saying so and leaves no file.
 * `told`: what the file's arrival is told through (a job's `write`). */
export async function exportFile<A>(
  out: string,
  make: (write: (bytes: Uint8Array, at: number) => Promise<void>) => Promise<A>,
  told: (run: () => void) => void = (run) => run(),
): Promise<A> {
  let made: A;
  await writeInStorage(
    out,
    async (put) => {
      made = await make(async (bytes, at) => {
        try {
          put(bytes, at);
        } catch (e) {
          if (!full(e)) throw e;
          if (!(await roomFor(Math.max(ROOM, bytes.length)))) throw new NoRoom();
          try {
            put(bytes, at);
          } catch (again) {
            throw full(again) ? new NoRoom() : again;
          }
        }
      });
    },
    told,
  );
  return made!;
}
