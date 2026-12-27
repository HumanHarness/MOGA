// A stored file another tab reads through its handle cannot be replaced or removed: the browser refuses it while any
// handle on it is open. So the tab that has to asks the others first: each lets its handles go at once, and takes the
// file up again, as it is then, once the asking tab has let the storage lock go (store.ts letGoHere).
// Checked in formal/opfs/LetGo.tla.

type Said = { tab: string; ask?: string; go?: string };
const ID = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random());
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('moga-let-go') : null;
/** How long the others have to answer. One that is frozen in the background never does: the change then waits, as any
 * write storage refuses. */
const ANSWER_MS = 500;

/** Asked by another tab to let go of a path, a file or a folder: `letGo` closes what this tab holds there and says
 * whether it held anything. */
let letGo: (abs: string) => boolean = () => false;
export const onAsk = (f: (abs: string) => boolean) => void (letGo = f);
/** Told of each tab that let go. */
const heard = new Set<(abs: string) => void>();
if (channel)
  channel.onmessage = ({ data }: MessageEvent<Said>) => {
    if (!data || data.tab === ID) return;
    if (data.ask && letGo(data.ask)) channel.postMessage({ tab: ID, go: data.ask } satisfies Said);
    if (data.go) for (const f of heard) f(data.go);
  };

/** A handle open on the file, or on one in the folder. */
const held = (err: unknown) => (err as Error | null)?.name === 'NoModificationAllowedError';

/** Does `act`, which changes the stored file or folder `abs`. Refused because a tab holds it, the others are asked to
 * let go, and it is done once they have; still refused, it throws as it did. Run under the storage lock (tabs.ts
 * `alone`), which keeps the others from taking the file up again before it is done. */
export async function onceLetGo<T>(abs: string, act: () => Promise<T>): Promise<T> {
  let refused: unknown;
  try {
    return await act();
  } catch (err) {
    if (!channel || !held(err)) throw err;
    refused = err;
  }
  let answers = 0;
  let wake = () => {};
  const hear = (p: string) => {
    if (p !== abs) return;
    answers++;
    wake();
  };
  heard.add(hear);
  const until = performance.now() + ANSWER_MS;
  try {
    channel.postMessage({ tab: ID, ask: abs } satisfies Said);
    // one more try for the tabs that answered since the last: several may hold it
    for (let seen = 0; ;) {
      while (answers === seen) {
        const left = until - performance.now();
        if (left <= 0) throw refused;
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, left);
          wake = () => (clearTimeout(t), resolve());
        });
      }
      seen = answers;
      try {
        return await act();
      } catch (err) {
        if (!held(err)) throw err;
        refused = err;
      }
    }
  } finally {
    heard.delete(hear);
  }
}
