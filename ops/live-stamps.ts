// What each synced file of a copy was when live sync last looked (ops/live-copy.ts): size, time and inode. On a Mac
// the folder's recursive watcher (FSEvents) drops some of a burst's events, more so with several watchers in one
// process, so a write it never reported is found by its stamp the next time anything in the folder is heard from, or
// at the latest within LOOK_MS: a burst whose every event was dropped is found too (formal/sync/Room.tla, the Deaf configs).
import path from 'node:path';
import { stamp } from './memo.ts';

/** How often a copy looks at every synced file's stamp while nothing in its folder is heard from (ms). */
export const LOOK_MS = 3000;

export class FileStamps {
  private was: Map<string, string> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private look: () => readonly [string, string[], (f: string) => boolean];
  /** `look`: the copy's folder, its synced files there now, and whether a file is gone from there by design (a lazy
   * copy's file left in the cloud, one still on its way), not removed here. */
  constructor(look: () => readonly [string, string[], (f: string) => boolean]) {
    this.look = look;
  }
  /** Looks at every file now, from here on the stamps compared with, and calls `tick` every `ms` till stop. */
  reset(tick: () => void, ms = LOOK_MS) {
    this.was = this.now(this.look());
    this.stop();
    this.timer = setInterval(tick, ms);
    this.timer.unref?.();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  /** The files changed, come or gone since they were last looked at (none before the first look). */
  changed(): string[] {
    const was = this.was;
    const seen = this.look();
    const now = (this.was = this.now(seen));
    if (!was) return [];
    const skip = seen[2];
    return [...[...now].filter(([f, s]) => was.get(f) !== s).map(([f]) => f), ...[...was.keys()].filter((f) => !now.has(f) && !skip(f))];
  }
  private now([dir, files]: readonly [string, string[], unknown]) {
    return new Map(files.map((f) => [f, stamp(path.join(dir, f))]));
  }
}
