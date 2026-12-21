// One start through stop, including every reconnect. Queued answers belong to
// a socket, while timers for gathering files and resuming downloads belong to
// the whole session (formal/sync/Session.tla).
import type { FromRoom } from '../core/sync-patch.ts';
import { AnswerWatch, helloWait } from './live-answer.ts';
import type { LiveSyncOptions, Socket } from './live-options.ts';
import { Rejoin } from './live-rejoin.ts';

export class LiveSession {
  ready = false;
  readonly watch = new AnswerWatch();
  readonly rejoining: Rejoin;
  private retry = 0;
  private connection?: { socket: Socket; lifetime: AbortController };
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private gather?: ReturnType<typeof setTimeout>;

  constructor(rejoin: () => void, recheck?: number) {
    this.rejoining = new Rejoin(rejoin, recheck);
  }

  get socket() {
    return this.connection?.socket;
  }
  get gathering() {
    return !!this.gather;
  }
  schedule(ms: number, fn: () => void) {
    this.gather ??= this.later(ms, () => {
      this.gather = undefined;
      fn();
    });
  }
  later(ms: number, fn: () => void) {
    const timer = setTimeout(() => {
      if (this.timers.delete(timer)) fn();
    }, ms);
    this.timers.add(timer);
    return timer;
  }
  retryHello(refusals: number, open: () => void) {
    this.later(helloWait(this.retry++, refusals), open);
  }

  open(
    o: LiveSyncOptions,
    hello: () => void,
    queue: (fn: () => Promise<void> | undefined) => void,
    receive: (m: FromRoom) => Promise<void>,
    lost: (s: Socket) => void,
  ) {
    const lifetime = new AbortController();
    const s = o.connect(lifetime.signal);
    this.connection = { socket: s, lifetime };
    s.onopen = () => {
      if (lifetime.signal.aborted) return;
      this.retry = 0;
      hello();
    };
    s.onmessage = (e) => {
      if (lifetime.signal.aborted) return;
      let m: FromRoom;
      try {
        m = JSON.parse(String(e.data)) as FromRoom;
      } catch {
        return;
      }
      queue(() => (lifetime.signal.aborted ? undefined : receive(m)));
    };
    s.onerror = () => {};
    s.onclose = () => !lifetime.signal.aborted && lost(s);
  }
  detach(close: boolean) {
    this.watch.clear();
    if (!this.connection) return;
    const { socket: s, lifetime } = this.connection;
    this.connection = undefined;
    lifetime.abort();
    s.onopen = s.onmessage = s.onclose = s.onerror = null;
    if (close) s.close();
  }
  stop() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.rejoining.clear();
    this.detach(true);
  }
}
