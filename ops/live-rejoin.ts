// Live sync's way back after the room turned this copy away for access (sync/access_ended, docs/decisions/sync.md#rejoin):
// a member let go of an organization may be added back, and nothing tells a copy that was turned away, since the room
// closed its socket. So it asks again on a backoff: a hello a minute after the refusal, then twice as long after each
// refusal, at most every ten minutes (the Hub reads a person's memberships again once they are ten minutes old,
// hub/workos.ts STALE_MS, so asking more often would not find them back sooner). A person who knows they were added back
// reconnects at once (live_sync_reconnect, 重新连接). Live again, the backoff starts over. A copy told that another process
// syncs it (sync/copy_busy) asks again the same way, sooner: that process ends, or its dead socket is let go.

/** How long after the first refusal the copy asks again (ms). */
export const REJOIN_MS = 60_000;
/** The longest wait between two hellos of a copy turned away (ms): six an hour, for as long as the project is open. */
export const REJOIN_MAX_MS = 10 * 60_000;

/** How long after the room said another process syncs this copy it first asks again (ms): the room lets a socket that fell
 * silent go after 90 s (hub/plans.ts SILENT_MS), so an app started again after a crash or a lost link is in by the third. */
export const BUSY_MS = 15_000;

/** The wait before the next hello after `tries` refusals in a row; first: the first wait. */
export const rejoinWait = (tries: number, first = REJOIN_MS) => Math.min(REJOIN_MAX_MS, first * 2 ** Math.min(tries, 30));

/** The copy's next hello while it is turned away: one timer at most, cleared when it is live again or stops. */
export class Rejoin {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private readonly hello: () => void;
  private readonly first: number;
  constructor(hello: () => void, first = REJOIN_MS) {
    this.hello = hello;
    this.first = first;
  }
  /** The socket last turned away: the room may say ACCESS_ENDED on it more than once before it closes. */
  private by?: object;
  /** Turned away with this code: asks again when what it was turned away for can pass by itself. */
  again(code: string | undefined, socket?: object | null) {
    if (code === 'sync/access_ended') this.refused(socket);
    if (code === 'sync/copy_busy') this.refused(socket, BUSY_MS);
  }
  /** Turned away (again) on `socket`: the next hello after a longer wait; once per socket. */
  refused(socket?: object | null, first = this.first) {
    if (socket && socket === this.by) return;
    this.clear();
    this.by = socket ?? undefined;
    this.timer = setTimeout(() => ((this.timer = null), this.hello()), rejoinWait(this.tries++, first));
    (this.timer as { unref?: () => void }).unref?.();
  }
  /** Joined: the next refusal waits the first wait again. */
  joined() {
    this.clear();
    this.tries = 0;
  }
  clear() {
    this.by = undefined;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
