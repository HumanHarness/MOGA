// What each synced file of a copy was when live sync last looked (ops/live-copy.ts): size, time and inode. This, not a
// folder watcher, is how a copy knows what was written: it looks whenever an operation says it wrote the project
// (ops/write-signal.ts), and every few seconds on its own, for what anything else wrote (an editor, git, Finder). A look
// also checks recent small files by content: what differs is read only where a stamp changed, and what is sent only
// where the content differs from what the room agreed. A project so large that a look takes long is looked at less
// often (at most a minute apart), so looking costs at most about 3 % of one core.
import path from 'node:path';
import { observe, type Observation } from './memo.ts';

/** How often a copy looks at its files' stamps when nothing was heard (ms), at the most and the least. */
export const LOOK_MS = 3000;
export const LOOK_MAX_MS = 60_000;
/** The pause after a look, as a multiple of how long it took. */
const SPACE = 30;
/** The pause before the next look on its own (ms), after one that took this long. */
export const lookPause = (took: number) => Math.min(LOOK_MAX_MS, Math.max(LOOK_MS, Math.round(took * SPACE)));

/** What a copy asks of its files' stamps. */
export type Stamps = Pick<FileStamps, 'start' | 'stop' | 'changed' | 'wrote' | 'saw'>;

/** What a taking gave (ops/project-watch.ts): `files` changed, came or went; `broken` are recorded and do not parse. */
export type Taken = { files: string[]; broken: string[] };
/** What a copy has of the one watch of its open project (ops/project-watch.ts). */
export type SharedLooks = {
  stamps: (carries: (rel: string) => boolean) => Stamps;
  /** Whether a file has changed and is not taken yet. */
  pending: (rel: string) => boolean;
  /** Hears what is taken while the copy is open; answers how to stop. */
  synced: (taken: (t: Taken) => void) => () => void;
};

export class FileStamps {
  private was: Map<string, Observation> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** How long the last look took (ms). */
  private took = 0;
  private look: () => readonly [string, string[]];
  /** `look`: the copy's folder and its synced files there now. */
  constructor(look: () => readonly [string, string[]]) {
    this.look = look;
  }
  /** Looks at every file now, from here on the stamps compared with, and calls `look` every few seconds (`every`) to
   * look again. */
  start(look: () => void) {
    this.stop();
    this.was = this.now();
    const next = () => {
      this.timer = setTimeout(() => {
        look();
        next();
      }, this.every());
      this.timer.unref?.();
    };
    next();
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
  /** The pause before the next look on its own (ms). */
  every() {
    return lookPause(this.took);
  }
  /** The files changed, come or gone since they were last looked at (none before the first look); `skip`: not here by
   * design (a lazy copy's file left in the cloud, one still on its way). */
  changed(skip: (f: string) => boolean): string[] {
    const was = this.was;
    const now = (this.was = this.now());
    if (!was) return [];
    return [...[...now].filter(([f, s]) => was.get(f)?.key !== s.key).map(([f]) => f), ...[...was.keys()].filter((f) => !now.has(f) && !skip(f))];
  }
  /** Whether this file was written, came or went since it was last looked at (false before the first look). */
  wrote(dir: string, f: string): boolean {
    const was = this.was?.get(f);
    return !!this.was && observe(path.join(dir, f), was).key !== (was?.key ?? '-');
  }
  /** These files were written by the copy itself (what the room sent, put here): their stamps now are the ones compared
   * with, so the next look does not take the copy's own write for the person's. Returns `files`. */
  saw(dir: string, files: readonly string[]): readonly string[] {
    const was = this.was;
    if (was) for (const f of files) was.set(f, observe(path.join(dir, f), was.get(f)));
    return files;
  }
  private now() {
    const t = performance.now();
    const [dir, files] = this.look();
    const m = new Map(files.map((f) => [f, observe(path.join(dir, f), this.was?.get(f))]));
    this.took = performance.now() - t;
    return m;
  }
}
