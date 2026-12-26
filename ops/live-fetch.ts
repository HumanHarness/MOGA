// The bytes files on their way to this copy (ops/live-copy.ts): each fetched outside the project's lock (it may
// take minutes), then put in place whole under it, while the room still points at those bytes.
import { same, type Bytes, type Files, type Origin } from '../core/sync-patch.ts';
import { liveFile } from './live-files.ts';
import type { MediaMover } from './live-options.ts';
import type { FetchStamps } from './live-sealed.ts';
import type { LiveSession } from './live-session.ts';
import type { Arrived } from './live-unread.ts';

/** What of the copy a fetch uses. */
export type FetchHost = {
  /** its folder, how it moves media, the project as the room has it, the run it is in (none: stopped) */
  copy: () => { dir: string; media?: MediaMover; shadow: Files | null; session?: LiveSession };
  /** the room's pointer for each file on its way, and how far it is */
  maps: () => { fetching: Map<string, Bytes>; received: Map<string, number>; arriving: FetchStamps };
  arrived: Arrived;
  queue: (fn: () => Promise<void>) => Promise<void>;
  lock: <T>(fn: () => T) => Promise<T>;
  /** bytes the person wrote over a file on its way stay, and go as any change here */
  written: () => void;
  /** while on, what is written is the room's, not a change here */
  writing: (on: boolean) => void;
  commit: (from: Origin | undefined) => void;
  /** the file is in place: gone again before the next look is a change here */
  saw: (f: string) => void;
  /** said, once the lock is let go */
  placed: (f: string) => void;
  emit: () => void;
};

export class Fetches {
  private readonly jobs = new Set<Promise<void>>();
  private readonly active = new Map<string, Promise<void>>();
  private readonly h: FetchHost;
  constructor(h: FetchHost) {
    this.h = h;
  }

  /** Those going on now; none when nothing is. */
  all = () => (this.jobs.size ? Promise.all(this.jobs) : undefined);
  /** The copy stopped: the next fetch of a file is a new one. */
  clear = () => this.active.clear();

  /** Gets a file's bytes the room points at, and puts them in place whole once they are here and still the ones the room
   * points at; then the change is recorded. */
  fetch(f: string, want: Bytes, from: Origin | undefined | null, over?: unknown, mine?: boolean): Promise<void> {
    const { h } = this;
    const { arrived } = h;
    const { dir, media, session } = h.copy();
    const key = `${f}\0${want.$bytes.chunks.join()}`; // the same bytes sealed or plain are another fetch
    h.maps().arriving.begin(dir, h.maps().fetching, f, want, over, mine);
    arrived.sweep(h.maps().fetching); // bytes kept for what this fetch takes over from
    h.emit();
    const going = this.active.get(key);
    if (going) return going;
    const here = () => h.copy().session === session;
    const again = () => (arrived.sweep(h.maps().fetching), h.copy().session && same(h.maps().fetching.get(f), want) && this.fetch(f, want, from));
    const later = (ms: number) => here() && session?.later(ms, again)?.unref?.();
    const job = (async () => {
      // none: kept from a try before (Arrived), not fetched again; null: tried again soon (a cut download resumes)
      const progress = (done: number) => here() && (h.maps().received.set(f, done), h.emit());
      const to = liveFile(dir, f);
      if (!to) return;
      const bytes = await arrived.fetch(f, want, to, (into) => media!.fetch(f, want.$bytes, into, progress, () => !here()));
      if (bytes === null) return void later(10_000);
      await h
        .queue(async () => {
          try {
            const placed = await h.lock(() => {
              if (!here()) return false; // the bytes go: kept, they could lie beside the file while this process runs
              h.written();
              const { fetching, received, arriving } = h.maps();
              arrived.sweep(fetching);
              if (!same(fetching.get(f), want) || !same(h.copy().shadow?.[f], want)) return;
              // unreadable now (being written?): nothing put over it; only this step is tried again, with the bytes kept
              if (arriving.unsure.has(f)) return void later(arrived.keep(f, want, bytes));
              const p = liveFile(dir, f);
              if (!p) return;
              h.writing(true);
              try {
                if (!arrived.put(f, want, p, bytes)) return void later(0); // the kept bytes went: fetched again
                h.saw(f); // before the commit: what another program writes from here on is a change here
                // a file brought on demand changes nothing in the project: no commit
                if (from !== null) h.commit(from);
              } finally {
                h.writing(false);
              }
              for (const on of [fetching, received]) on.delete(f);
            });
            if (here() && placed !== false) h.placed(f);
          } catch {
            // not put in place (Windows refuses to replace a file another app holds): kept, tried again, the job settled
            if (here()) later(arrived.keep(f, want, bytes));
          }
        })
        .finally(() => arrived.finish(bytes));
    })();
    this.jobs.add(job);
    this.active.set(key, job);
    void job.finally(() => {
      this.jobs.delete(job);
      if (this.active.get(key) === job) this.active.delete(key);
    });
    return job;
  }
}
