// A file written here while the copy works out what to write for the room's news (docs/decisions/sync.md#late). The copy
// looks at every stamp, reads the files changed here and plans from those; another program (an editor, an agent's own
// file tool, git) takes no lock of ours and may write at any moment after. Such a write is in no plan, and writing the
// plan over it lost it, on disk and in the history (#2962). So each file is asked for again right before it is written.
// One written since the look keeps that write: a document's goes over the room's value, as a held file's edit does
// (live-tsx.ts), bytes stay, or go beside the room's new file of that name; and it is a change here, sent like any other.
import fs from 'node:fs';
import path from 'node:path';
import { beside } from '../core/sync-beside.ts';
import { branchHash } from '../core/branch-file.ts';
import { isBytes, same, type Bytes, type Files, type Origin } from '../core/sync-patch.ts';
import { sameBytes } from './live-sealed.ts';
import type { Stamps } from './live-stamps.ts';
import type { TsxFiles } from './live-tsx.ts';
import type { Unread } from './live-unread.ts';
import { syncedBytes } from './sync-kinds.ts';

/** What the copy planned from: these files as it read them, those not changed here as the room had them (undefined:
 * not there). A copy: the room's files are changed in place, and an element may take another id in the plan. */
export function planned(files: Iterable<string>, here: ReadonlySet<string>, local: Files, room: Files): Files {
  return Object.fromEntries([...files].map((f) => [f, structuredClone(here.has(f) ? local[f] : room[f])]));
}

/** What a copy (ops/live-copy.ts) lends: reading a file against what was planned from, the room's files, fetching bytes
 * over a file that may hold a change here, and saying a file is changed here. */
export type LateCopy = {
  read: (f: string, seen: Files) => unknown;
  room: () => Files;
  fetch: (f: string, want: Bytes, from: Origin | undefined, over: unknown) => void;
  touch: (f: string) => void;
};

export class Late {
  private readonly dir: string;
  private readonly stamps: Stamps;
  private readonly tsx: TsxFiles;
  private readonly unread: Unread;
  private readonly c: LateCopy;
  constructor(dir: string, stamps: Stamps, tsx: TsxFiles, unread: Unread, c: LateCopy) {
    [this.dir, this.stamps, this.tsx, this.unread, this.c] = [dir, stamps, tsx, unread, c];
  }

  /** Files that cannot be read now and may hold a change here (kept: from what, live-unread.ts `mine`) are never written
   * over: a document's change goes over the room's once it can be read (as a held one's), and bytes are put in place
   * only if it held none (FetchStamps). */
  unreadable(kept: ReadonlyMap<string, unknown>, want: Files, from: Origin | undefined): void {
    for (const [f, was] of kept) {
      const to = want[f];
      if (!syncedBytes(f) && !branchHash(f)) this.tsx.hold(f, was, to);
      else if (isBytes(to) && !same(was, to)) this.c.fetch(f, to, from, was);
    }
  }

  /** Whether the file was written here since the copy looked. */
  has = (f: string) => !branchHash(f) && this.stamps.wrote(this.dir, f);

  /** Right before `want` is written at f. False: what the plan was made from is still there, write it. Else the write
   * made here meanwhile is kept, and want[f] is what the file is now: 'written' with the room's change in it, or 'kept'
   * as it is on disk. */
  keep(f: string, seen: Files, want: Files, from: Origin | undefined): false | 'written' | 'kept' {
    if (!this.has(f)) return false;
    return syncedBytes(f) ? this.bytes(f, seen[f], want, from) : this.document(f, seen[f], want);
  }

  private document(f: string, was: unknown, want: Files): false | 'written' | 'kept' {
    const { tsx, unread } = this;
    const over = (value: unknown) => (tsx.late(f, was, value), this.c.read(f, { [f]: was }));
    const waits = () => unread.has(f) || tsx.held().includes(f);
    // touched, or written again by the copy in its canonical bytes
    if (same(over(was), was) && !waits()) return false;
    const now = over(want[f]);
    if (unread.has(f)) unread.since(f, was);
    this.c.touch(f);
    if (waits()) return 'kept';
    put(want, f, now);
    return 'written';
  }

  private bytes(f: string, was: unknown, want: Files, from: Origin | undefined): false | 'kept' {
    const { dir, unread } = this;
    const now = this.c.read(f, { [f]: was });
    if (unread.has(f)) {
      unread.since(f, was);
      this.unreadable(new Map([[f, was]]), want, from);
      this.c.touch(f);
      return 'kept';
    }
    if (same(now, was) || sameBytes(now, was)) return false;
    // both put a new file at this path: this one goes beside the room's, as a file made here before the look does
    const files = { ...this.c.room(), ...want };
    const name = was === undefined && isBytes(now) ? beside(files, [{ file: f, path: [], value: now, fresh: [f] }]).names.get(f) : undefined;
    if (name !== undefined) {
      fs.renameSync(path.join(dir, f), path.join(dir, name));
      this.c.touch(name);
      return false;
    }
    put(want, f, now);
    this.c.touch(f);
    return 'kept';
  }
}

function put(files: Files, f: string, value: unknown) {
  if (value === undefined) delete files[f];
  else files[f] = value;
}
