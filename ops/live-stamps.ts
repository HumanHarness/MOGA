// What each synced file of a copy was when live sync last looked (ops/live-copy.ts): size, time and inode. On a Mac
// the folder's recursive watcher (FSEvents) drops some of a burst's events, more so with several watchers in one
// process, so a write it never reported is found by its stamp the next time anything in the folder is heard from, or
// at the latest a few seconds later, when the copy looks again on its own (a burst whose every event was dropped).
import path from 'node:path';
import { stamp } from './memo.ts';

/** How often a copy looks at its files' stamps when nothing was heard (ms). */
export const LOOK_MS = 3000;

export class FileStamps {
  private was: Map<string, string> | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private look: () => readonly [string, string[]];
  /** `look`: the copy's folder and its synced files there now. */
  constructor(look: () => readonly [string, string[]]) {
    this.look = look;
  }
  /** Looks at every file now, from here on the stamps compared with, and calls `look` every LOOK_MS to look again. */
  start(look: () => void) {
    this.stop();
    this.was = this.now();
    this.timer = setInterval(look, LOOK_MS);
    this.timer.unref?.();
  }
  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
  }
  /** The files changed, come or gone since they were last looked at (none before the first look); `skip`: not here by
   * design (a lazy copy's file left in the cloud, one still on its way). */
  changed(skip: (f: string) => boolean): string[] {
    const was = this.was;
    const now = (this.was = this.now());
    if (!was) return [];
    return [...[...now].filter(([f, s]) => was.get(f) !== s).map(([f]) => f), ...[...was.keys()].filter((f) => !now.has(f) && !skip(f))];
  }
  private now() {
    const [dir, files] = this.look();
    return new Map(files.map((f) => [f, stamp(path.join(dir, f))]));
  }
}
