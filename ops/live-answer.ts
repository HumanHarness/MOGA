// Live sync's wait for the room's answer to a change (docs/decisions/sync.md#reconnect), this copy's side. A room that
// fails part way through a change applies none of it and answers `retry`; one that fails before it can say anything
// answers nothing, and the copy would stay in sending for as long as its socket stays open, every later edit here
// waiting behind it while the Studio shows live. So the copy waits at most ANSWER_MS, then lets the socket go and says
// hello again: the answer says whether the room applied the change. formal/sync Fails.cfg, NoWatchdog.cfg.

/** How long a copy waits for the room's answer to a change (ms). The room answers in well under a second; a minute
 * covers a slow D1 and a large message on a slow line. */
export const ANSWER_MS = 60_000;

/** One timer for the change on its way: armed when it is sent, given up when it fires while `still()` holds. */
export class AnswerWatch {
  private timer: ReturnType<typeof setTimeout> | null = null;
  arm(ms: number, still: () => boolean, giveUp: () => void) {
    this.clear();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (still()) giveUp();
    }, ms);
  }
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** How long to wait before saying hello again (ms): 1, 2, 4 … 30 seconds by the drops in a row, and longer while the
 * room keeps answering `retry` (refusals in a row), so a Hub that cannot keep changes is not asked every second. */
export const helloWait = (drops: number, refusals: number) => Math.min(30_000, 1000 * 2 ** Math.max(drops, refusals - 1));
