// The page of test/web-search-db.test.ts: search's index as the web version keeps it (web/src/search-db.ts) in a
// worker, as the engine worker has it, and `search(scope, docs, words)` asking it. `leave()` tells it the page is being left. `writeOld(file)` leaves
// an earlier version's index there (old.ts).
import type { Doc } from '../../ops/search-index.ts';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { done: (keys: string[]) => void; fail: (e: Error) => void }>();
let next = 0;
worker.onmessage = (e: MessageEvent<{ id: number; keys?: string[]; error?: string }>) => {
  const w = waiting.get(e.data.id)!;
  waiting.delete(e.data.id);
  if (e.data.error) w.fail(new Error(e.data.error));
  else w.done(e.data.keys!);
};
Object.assign(globalThis, {
  search: (scope: string, docs: Doc[], words: string[][]) =>
    new Promise<string[]>((done, fail) => {
      const id = next++;
      waiting.set(id, { done, fail });
      worker.postMessage({ id, scope, docs, words });
    }),
  leave: () => worker.postMessage('leave'),
  writeOld: (file: string) =>
    new Promise<void>((done, fail) => {
      const old = new Worker(new URL('./old.ts', import.meta.url), { type: 'module' });
      old.onmessage = () => (old.terminate(), done());
      old.onerror = (e) => fail(new Error(e.message));
      old.postMessage(file);
    }),
  searchReady: true,
});
