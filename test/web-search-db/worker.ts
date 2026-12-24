// The worker of test/web-search-db.test.ts: ops/search-index.ts over web/src/search-db.ts, as in the engine worker.
import { matching, useIndexStore, type Doc } from '../../ops/search-index.ts';
import { webIndexStore } from '../../web/src/search-db.ts';

useIndexStore(webIndexStore());
self.onmessage = async (e: MessageEvent<{ id: number; scope: string; docs: Doc[]; words: string[][] }>) => {
  const { id, scope, docs, words } = e.data;
  try {
    self.postMessage({ id, keys: [...(await matching(scope, docs, words))].sort() });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
