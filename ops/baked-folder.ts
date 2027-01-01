// What a folder of baked frames holds (ops/engine-baked.ts), and which frame makes room for a new one. The folder is
// read when a process first writes to it, and its names again now and then, for what other processes and the sweep of
// all the caches did (ops/cache-sweep.ts); between that, this process keeps count of what it writes and reads. Asking
// the folder at every write took longer than a frame lasts with 1500 files on Windows (#3244).
//
// The frame used longest ago makes room, but never one of the film as it stands that was used in the last five minutes
// (docs/decisions/frame-supply.md section 2.5, rule 4). A film is played from its start again and again, so the frames
// used longest ago are the next to play: a film a little longer than the folder holds found none of its frames there
// (#3242). The new frame, just shown, is the one that is needed last, so it is the one not kept.
import fs from 'node:fs';
import path from 'node:path';
import { IN_USE_MS } from './disk-budget.ts';

/** How long what other processes wrote or removed may go unseen. */
const LOOK_MS = 30_000;
/** Files looked at together when a folder is first read. */
const TOGETHER = 64;
/** The most frames that go for one write. A budget that shrank is then reached over several writes, and none of them
 * keeps the server from answering. */
const GO_AT_ONCE = 32;

type Frame = { size: number; used: number };

export class BakedFolder {
  /** every frame, the one used longest ago first */
  private frames = new Map<string, Frame>();
  private looked = Number.NEGATIVE_INFINITY;
  private looking: Promise<void> | undefined;
  bytes = 0;
  /** when the frame used last of those let go for room had been used (ms) */
  letGo: number | undefined;

  private readonly dir: string;
  private readonly match: RegExp;
  private readonly tidy: (names: string[]) => void;
  /** `match`: which files are frames. `tidy` hears every name, each time the folder is read. */
  constructor(dir: string, match: RegExp, tidy: (names: string[]) => void) {
    this.dir = dir;
    this.match = match;
    this.tidy = tidy;
  }

  /** Reads the folder when it has not been for a while. */
  async look(): Promise<void> {
    if (Date.now() - this.looked < LOOK_MS) return;
    await (this.looking ??= this.read().finally(() => {
      this.looking = undefined;
    }));
  }

  private async read() {
    const began = Date.now();
    const names = await fs.promises.readdir(this.dir).catch(() => [] as string[]);
    this.tidy(names);
    const there = new Set(names.filter((n) => this.match.test(n)));
    const unknown = [...there].filter((n) => !this.frames.has(n));
    for (let at = 0; at < unknown.length; at += TOGETHER)
      await Promise.all(
        unknown.slice(at, at + TOGETHER).map(async (name) => {
          const st = await fs.promises.stat(path.join(this.dir, name)).catch(() => undefined);
          if (st && !this.frames.has(name)) this.set(name, { size: st.size, used: st.mtimeMs });
        }),
      );
    // one written while the folder was being read is not in its names
    for (const [name, f] of this.frames) if (!there.has(name) && f.used < began) this.drop(name);
    if (unknown.length) this.frames = new Map([...this.frames].sort((a, b) => a[1].used - b[1].used));
    this.looked = began;
  }

  private drop(name: string) {
    this.bytes -= this.frames.get(name)?.size ?? 0;
    this.frames.delete(name);
  }
  private set(name: string, f: Frame) {
    this.drop(name);
    this.frames.set(name, f);
    this.bytes += f.size;
  }

  /** A frame of `size` bytes was written, or read (`size` left out). */
  use(name: string, size = this.frames.get(name)?.size): void {
    if (size !== undefined) this.set(name, { size, used: Date.now() });
  }

  /** Makes room for a frame `name` of `size` bytes within `budget`; false when what would have to go is in use. `since`
   * is when the film came to stand as it does: what was used before it is another film's, or how this one was. Without
   * it only the order of use counts. */
  makeRoom(name: string, size: number, budget: number, since = Number.POSITIVE_INFINITY): boolean {
    const over = () => this.bytes - (this.frames.get(name)?.size ?? 0) + size > budget;
    if (size > budget) return false;
    let gone = 0;
    // those that stay after all go to the end of what is walked here, and would come round again
    let stayed = 0;
    for (const [oldest, known] of this.frames) {
      if (!over() || gone >= GO_AT_ONCE || stayed >= GO_AT_ONCE) break;
      if (oldest === name) continue;
      const spared = (used: number) => used >= since && Date.now() - used < IN_USE_MS;
      const file = path.join(this.dir, oldest);
      // another process may have read it since, or removed it
      const st = fs.statSync(file, { throwIfNoEntry: false });
      if (!st) {
        this.drop(oldest);
        continue;
      }
      if (spared(known.used)) break;
      if (st.mtimeMs > known.used && spared(st.mtimeMs)) {
        this.set(oldest, { size: st.size, used: st.mtimeMs });
        stayed++;
        continue;
      }
      try {
        fs.rmSync(file, { force: true });
      } catch {
        this.use(oldest); // being read, on Windows
        stayed++;
        continue;
      }
      this.drop(oldest);
      gone++;
      this.letGo = Math.max(st.mtimeMs, this.letGo ?? 0);
    }
    return !over() || gone >= GO_AT_ONCE;
  }
}
