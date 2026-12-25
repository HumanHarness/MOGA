// What waits on `<Html>` pages while the tab is in the background, where the browser paints nothing (web.md section 7a).
// A job somebody follows (an export) waits for the tab and says why; any other work (a still or a draft an agent asked
// for) fails with the reason once the tab has been behind for `LIMIT`, and so does one queued after such a job.

/** How long the tab may be in the background, on end, before work nobody follows gives up. */
export const LIMIT = 15_000;
const TICK = 1000;

export function tabBehind(hidden: () => boolean | Promise<boolean>, limit = LIMIT, tick = TICK) {
  /** The page draws waited for now. */
  let drawing = 0;
  /** Since when the tab has been seen behind with one waited for. */
  let since: number | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  const heard = new Set<(ms: number) => void>();
  async function look() {
    const is = await Promise.resolve(hidden()).catch(() => false);
    if (!drawing || !is) return void (since = null);
    since ??= performance.now();
    for (const f of heard) f(performance.now() - since);
  }
  /** `draw` waited for: the tab is looked at until it is over. */
  async function during<A>(draw: Promise<A>): Promise<A> {
    if (!drawing++) timer = setInterval(() => void look(), tick);
    try {
      return await draw;
    } finally {
      if (!--drawing) {
        clearInterval(timer);
        since = null;
      }
    }
  }
  /** Calls `f` at each look that finds a draw waiting for the tab, with how long it has. Answers what stops it. */
  function listen(f: (ms: number) => void): () => void {
    heard.add(f);
    return () => void heard.delete(f);
  }
  /** `work`, or the error `end` makes once the tab has been behind for the limit. */
  function orEnd<A>(work: Promise<A>, end: () => Error): Promise<A> {
    let stop = () => {};
    const over = new Promise<never>((_, no) => (stop = listen((ms) => ms >= limit && (stop(), no(end())))));
    return Promise.race([work, over]).finally(() => stop());
  }
  return { during, listen, orEnd };
}
