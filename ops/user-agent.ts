// How MOGA names itself to the servers it calls (the Hub counts a `moga` user-agent as one of its own node processes,
// hub/usage.ts). In a browser (the web version's tab or worker, the phone app's engine page) the browser names itself:
// a user-agent header of ours there only makes each call a preflighted one, which the Hub refuses (its allowed headers
// leave user-agent out), so a call from the phone app failed with "Load failed".

/** Running in a browser's page or worker, not Node. */
export const IN_BROWSER =
  typeof (globalThis as { document?: unknown }).document !== 'undefined' ||
  typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined';

/** The headers that name MOGA: none in a browser. */
export const mogaAgent = (): Record<string, string> => (IN_BROWSER ? {} : { 'user-agent': 'moga' });
