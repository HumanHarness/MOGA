// How often a window asks for its project's event stream again (live.ts followProject). A stream that ran and dropped
// is asked again after a second; one that would not open (the server is down, a tab its service worker does not answer
// for) later and later, up to RETRY_MAX: never once a second for as long as the window stays open, which on the web
// is a billed request each time (cost/retry-loop).
export const RETRY_MAX = 5 * 60_000;
export const retryWait = (failures: number) => Math.min(RETRY_MAX, 1000 * 2 ** Math.max(0, failures - 1));
