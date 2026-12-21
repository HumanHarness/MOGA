// A live-synced copy's media in an end-to-end encrypted project (ops/seal.ts, docs/decisions/sync.md#e2ee): how the
// room is to name a file here, and which changes wait for this device to hold the project's key. A device without the
// key never sends a file plain, never takes a file it has not fetched for one it has (a later start with the key would
// say it was removed, and remove it from every copy), and never takes a file the room changed meanwhile for the room's
// (a later start with the key would send the stale bytes over the newer ones). formal/e2ee/Locked.tla.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isBytes, type Bytes, type Change, type Files } from '../core/sync-patch.ts';
import { hashFile, type Cached } from './cloud.ts';
import type { MediaMover } from './live-options.ts';
import { comingPointer } from './media-later.ts';
import { gone } from './live-unread.ts';
import { keySaved, projectE2ee, sealId, sealOf, trySealOf, type Seal } from './seal.ts';

/** Whether the project in dir is end-to-end encrypted and this device holds no key that opens it. */
export const lockedOut = (dir: string) => !!projectE2ee(dir) && !trySealOf(dir);

/** A media file of a live-synced project as its room is to name it (sync.md#media): still to come, as the cloud names
 * it; else its hashes here, sealed in an end-to-end encrypted project. On a device without that project's key, the
 * room's pointer when this file is the one it names (the plain sha256 says so, no key needed), or one the room names
 * under another path (`all`: a file moved or copied here), else the file's plain hashes: a change that waits for the
 * key (heldForKey), or bytes to fetch. Throws when the file is not here. */
export function livePointer(dir: string, rel: string, cache: Record<string, Cached>, room: unknown, all?: Files): Bytes {
  const coming = comingPointer(dir, rel);
  if (coming)
    return {
      $bytes: {
        size: coming.size,
        sha256: coming.sha256,
        chunks: coming.chunks,
      },
    };
  const abs = path.join(dir, rel);
  let seal: Seal | null;
  try {
    seal = sealOf(dir);
  } catch {
    // the file as it was last named here with the key, while it has not changed since: a change sent sealed just
    // before the key went is not taken for another one
    const e = projectE2ee(dir);
    const c = cache[rel];
    const st = fs.statSync(abs);
    if (e && c && c.sealed === sealId(e) && c.size === st.size && c.mtimeMs === st.mtimeMs)
      return { $bytes: { size: c.size, sha256: c.sha256, chunks: [...c.chunks] } };
    const { size, sha256, chunks } = hashFile(abs, rel, cache, null);
    const these = (v: unknown): v is Bytes => isBytes(v) && v.$bytes.size === size && v.$bytes.sha256 === sha256;
    // a file's sealed chunks depend only on the project and its sha256 (seal.ts): the same bytes the room names under
    // another path are those very chunks, in the cloud already
    const named = these(room) ? room : Object.values(all ?? {}).find(these);
    if (named) return structuredClone(named);
    return { $bytes: { size, sha256, chunks } };
  }
  const { size, sha256, chunks } = hashFile(abs, rel, cache, seal);
  return { $bytes: { size, sha256, chunks } };
}

/** Whether the file here is the very one `want` names (its size and plain sha256: no key needed); false when it is not
 * here or cannot be read. */
export function holds(dir: string, rel: string, cache: Record<string, Cached>, want: Bytes): boolean {
  try {
    const here = livePointer(dir, rel, cache, want).$bytes;
    return here.size === want.$bytes.size && here.sha256 === want.$bytes.sha256;
  } catch {
    return false;
  }
}

/** Whether two pointers name the same bytes (size and plain sha256), whatever their chunks: a device without the key
 * names a file here by its plain chunks until the room names those bytes sealed, so the bytes here are the ones wanted
 * and nothing is fetched for them. */
export const sameBytes = (a: unknown, b: unknown) => isBytes(a) && isBytes(b) && a.$bytes.size === b.$bytes.size && a.$bytes.sha256 === b.$bytes.sha256;

/** Whether the file on disk at rel is already the bytes `want` names in other chunks (sameBytes), `have` being what
 * reading it answered. Never for a file on its way (`fetching`), nor one not on disk (left in the cloud, still to come),
 * whose pointer is the room's earlier one: encryption turned on or off names the same bytes by other chunks, and keeping
 * that pointer would fetch chunks the room no longer names (sealed ones without the key, again and again) or never
 * put the file in place. */
export const sameOnDisk = (dir: string, rel: string, have: Files, want: Files, fetching: Map<string, Bytes>) =>
  !fetching.has(rel) && sameBytes(have[rel], want[rel]) && fs.existsSync(path.join(dir, rel));

/** Whether the room already names these very bytes (size, sha256 and chunks) at some path: they are in the cloud whole
 * (a room never names bytes the cloud lacks), so nothing goes up for them. */
export const namedByRoom = (room: Files, v: Bytes) =>
  Object.values(room).some(
    (r) => isBytes(r) && r.$bytes.size === v.$bytes.size && r.$bytes.sha256 === v.$bytes.sha256 && r.$bytes.chunks.join() === v.$bytes.chunks.join(),
  );

/** Whether a file's bytes are in the cloud already (the room names them): then none go up, and what its media entry
 * said of why they were not (held for the key, the space full), which an upload clears, goes too (`named`). */
export async function inCloud(room: Files, rel: string, v: Bytes, media: MediaMover): Promise<boolean> {
  if (!namedByRoom(room, v)) return false;
  await media.named?.(rel);
  return true;
}

/** The files whose changes put bytes in the room that this device cannot seal: they stay changed here, unsent, until it
 * holds the project's key. None when the project is not sealed or the key is here; never bytes the room names already
 * (a file moved here: its removal and its new name go together). */
export function heldForKey(dir: string, changes: Change[], room: Files): Set<string> {
  const bytes = changes.filter((c) => 'value' in c && isBytes(c.value) && !namedByRoom(room, c.value)).map((c) => c.file);
  return new Set(bytes.length && lockedOut(dir) ? bytes : []);
}

/** What a copy's changes wait for the key with: the files held back, looked at again every RETRY ms while any are (the
 * key may come with e2ee_unlock, which writes no project file). A file added here, which the room names nothing at, is
 * said on its media entry (`mark`: upload state `locked`), so every other copy shows why it is not there yet. */
export class KeyWait {
  static RETRY = 30_000;
  /** the files that wait, as of every send: a send that names others leaves them listed */
  readonly files = new Set<string>();
  private readonly marked = new Set<string>();
  private readonly mark: (rel: string) => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(mark: (rel: string) => void = () => {}) {
    this.mark = mark;
  }
  /** changes (of the files `ready`, measured against the room's files) without those that wait for the key; again is
   * called once, later, while any wait. */
  hold(dir: string, changes: Change[], ready: Iterable<string>, room: Files, again: () => void): Change[] {
    const held = heldForKey(dir, changes, room);
    for (const f of ready) if (!held.has(f)) this.files.delete(f);
    for (const f of held) this.files.add(f);
    for (const f of this.marked) if (!this.files.has(f)) this.marked.delete(f);
    for (const f of held) {
      if (room[f] !== undefined || this.marked.has(f)) continue;
      this.marked.add(f);
      this.mark(f);
    }
    if (!this.files.size) return (this.stop(), changes);
    this.timer ??= setTimeout(this.retry, KeyWait.RETRY);
    this.timer.unref?.();
    // the key put here (e2ee_unlock): tried again at once, not at the next retry (#2042: 待解锁 up to RETRY after it)
    this.again = again;
    keySaved.add(this.retry);
    return changes.filter((c) => !held.has(c.file));
  }
  private again?: () => void;
  private readonly retry = () => {
    const again = this.again;
    this.stop();
    again?.();
  };
  stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.again = undefined;
    keySaved.delete(this.retry);
  }
}

/** What each file on its way here was on disk when its fetch began (size, time and inode, as FileStamps, or absent;
 * with the plain sha256 of the bytes it goes over), kept across a restart. Bytes written over it here since end that
 * fetch and are a change here like any other (sent, or held for the key), never put over by what was on its way
 * (formal/e2ee/Locked.tla EditEnds). A new stamp over the same bytes (a touch, a copy tool keeping the file) is not
 * such a write: taken for one, the older bytes would go back over the room's once the key is here. Without the key a
 * fetch waits as long as the key is away, so the person may well write the file meanwhile. */
export class FetchStamps {
  private readonly at: Map<string, string>;
  /** Files on their way with a new stamp that cannot be read now (ops/live-unread.ts): neither written over nor the same
   * yet, so their fetch stays and what arrives is not put over them until they can be read (live-unread.ts Arrived). A
   * folder in a file's place is no such file: it was written over. */
  readonly unsure = new Set<string>();
  constructor(kept?: Record<string, string>) {
    this.at = new Map(Object.entries(kept ?? {}));
  }
  /** Puts rel on its way (`fetching`) to be `want`; when it was not, what is on disk now is what the fetch goes over
   * (`over`: its pointer as read here, which is the room's earlier one, else the change here would be kept on top). A
   * file that could not be read and may hold a change made here (`mine`, live-unread.ts Unread.mine) is looked at by
   * its bytes (`?`, never its stamp) while it cannot be opened: `over` is what its change started from, and bytes other
   * than those (any, with none) end the fetch and go as a change here. Any other file is looked at by its stamp, even
   * one that cannot be opened now: nothing here says it was changed, so only a write since (a new stamp) ends the fetch
   * (by `?` with nothing to judge its bytes by, its own stamp ended it, and its old bytes went back over the room's). */
  begin(dir: string, fetching: Map<string, Bytes>, rel: string, want: Bytes, over?: unknown, mine = false) {
    if (!fetching.has(rel) || !this.at.has(rel)) this.at.set(rel, (mine ? lookOf : stampOf)(dir, rel) + (isBytes(over) ? ` ${over.$bytes.sha256}` : ''));
    fetching.set(rel, want);
  }
  /** Ends the fetches of the files on their way written here since they began (on disk, with another stamp and other
   * bytes), taking them out of `fetching` and `received`: those files, changed here. A restart measures against the
   * stamps it kept, so a fetch ended here and not yet recorded ends again. */
  ended(dir: string, fetching: Map<string, Bytes>, received: Map<string, number>, cache: Record<string, Cached>): string[] {
    const out: string[] = [];
    for (const [f, kept] of this.at) {
      if (!fetching.has(f)) continue;
      const [was, sha] = kept.split(' ');
      const now = stampOf(dir, f);
      this.unsure.delete(f);
      // absent: not here by design (still to come, or left in the cloud), never a removal here
      if (now === was || now === '-') continue;
      // a folder put in its place: the file was removed here and the folder's files are new (live-unread.ts gone)
      const folder = fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.isDirectory();
      const is = sha && !folder ? plainSha(path.join(dir, f), f, cache, was.split(':')[2] === now.split(':')[2]) : null;
      // there and not readable now (another app may be writing it): looked at again by its old stamp until it can be
      if (is === undefined) {
        this.unsure.add(f);
        continue;
      }
      if (is === sha) {
        this.at.set(f, `${now} ${sha}`); // touched: the same bytes, looked at by their new stamp from now on
        continue;
      }
      this.at.delete(f);
      fetching.delete(f);
      received.delete(f);
      out.push(f);
    }
    return out;
  }
  /** For the copy's agreement (live-keep.ts): the stamps of the files still on their way. */
  saved(fetching: Map<string, Bytes>): Record<string, string> {
    for (const f of this.at.keys()) if (!fetching.has(f)) this.at.delete(f);
    return Object.fromEntries(this.at);
  }
}
const stampOf = (dir: string, rel: string) => {
  const st = fs.statSync(path.join(dir, rel), { throwIfNoEntry: false });
  return st ? `${st.size}:${st.mtimeMs}:${st.ino}` : '-';
};
/** The stamp a fetch begins with: `?` for a file there that cannot be opened now, which no stamp is. */
const lookOf = (dir: string, rel: string) => {
  const stamp = stampOf(dir, rel);
  if (stamp === '-') return stamp;
  try {
    fs.closeSync(fs.openSync(path.join(dir, rel), 'r'));
    return stamp;
  } catch (e) {
    return gone(e) ? stamp : '?';
  }
};
/** A file's plain sha256 (needs no key): the cache's when it has the file as it is and the file is the one it was (`same`
 * inode: a file moved into place keeping the size and time is another), else read here (the cache is left as it is: an
 * entry there may be sealed). Undefined when it cannot be read (busy, not allowed, a folder, gone meanwhile): neither a
 * write over a fetch nor the same bytes until it can be read (taken for a write, the fetch ended and the next read sent
 * the file as removed), and a look never throws for it (a timer's look would stop the app, a fetch's never finish). */
function plainSha(abs: string, rel: string, cache: Record<string, Cached>, same: boolean): string | undefined {
  try {
    const st = fs.statSync(abs);
    const c = cache[rel];
    if (same && c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.sha256;
    const whole = crypto.createHash('sha256');
    const fd = fs.openSync(abs, 'r');
    try {
      const b = Buffer.alloc(1 << 22);
      for (let n; (n = fs.readSync(fd, b, 0, b.length, null)) > 0;) whole.update(b.subarray(0, n));
    } finally {
      fs.closeSync(fd);
    }
    return 'sha256-' + whole.digest('hex');
  } catch {
    return undefined;
  }
}
