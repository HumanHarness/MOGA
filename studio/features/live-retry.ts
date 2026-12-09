// How often a window asks for its project's event stream again (live.ts followProject). A stream that ran and dropped
// is asked again after a second; one that would not open (the server is down, a tab its service worker does not answer
// for) later and later, up to RETRY_MAX: never once a second for as long as the window stays open, which on the web
// is a billed request each time (cost/retry-loop). After GIVE_UP_MS of tries that all failed it stops, and the person
// reconnects by hand.
export const RETRY_MAX = 5 * 60_000;
export const retryWait = (failures: number) => Math.min(RETRY_MAX, 1000 * 2 ** Math.max(0, failures - 1));
/** How long a stream may keep failing before the window stops asking for it (and says so, with 重新连接). */
export const GIVE_UP_MS = 10 * 60_000;
/** Whether to stop: the time since the last stream that opened (or since the first try) passed GIVE_UP_MS. */
export const givesUp = (failingSince: number | null, now: number) => failingSince !== null && now - failingSince >= GIVE_UP_MS;
