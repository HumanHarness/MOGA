// A live-synced copy's media in an end-to-end encrypted project (ops/seal.ts, docs/decisions/sync.md#e2ee): how the
// room is to name a file here, and which changes wait for this device to hold the project's key. A device without the
// key never sends a file plain, never takes a file it has not fetched for one it has (a later start with the key would
// say it was removed, and remove it from every copy), and never takes a file the room changed meanwhile for the room's
// (a later start with the key would send the stale bytes over the newer ones). formal/e2ee/Locked.tla.
import fs from 'node:fs';
import path from 'node:path';
import { isBytes, type Bytes, type Change } from '../core/sync-patch.ts';
import { hashFile, type Cached } from './cloud.ts';
import { comingPointer } from './media-later.ts';
import { projectE2ee, sealId, sealOf, trySealOf, type Seal } from './seal.ts';

/** Whether the project in dir is end-to-end encrypted and this device holds no key that opens it. */
export const lockedOut = (dir: string) => !!projectE2ee(dir) && !trySealOf(dir);

/** A media file of a live-synced project as its room is to name it (sync.md#media): still to come, as the cloud names
 * it; else its hashes here, sealed in an end-to-end encrypted project. On a device without that project's key, the
 * room's pointer when this file is the one it names (the plain sha256 says so, no key needed), else the file's plain
 * hashes: a change that waits for the key (heldForKey), or bytes to fetch. Throws when the file is not here. */
export function livePointer(dir: string, rel: string, cache: Record<string, Cached>, room: unknown): Bytes {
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
    if (isBytes(room) && room.$bytes.size === size && room.$bytes.sha256 === sha256) return structuredClone(room);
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

/** The files whose changes put bytes in the room that this device cannot seal: they stay changed here, unsent, until it
 * holds the project's key. None when the project is not sealed or the key is here. */
export function heldForKey(dir: string, changes: Change[]): Set<string> {
  const bytes = changes.filter((c) => 'value' in c && isBytes(c.value)).map((c) => c.file);
  return new Set(bytes.length && lockedOut(dir) ? bytes : []);
}

/** What a copy's changes wait for the key with: the files held back from its last send, looked at again every RETRY ms
 * while any are (the key may come with e2ee_unlock, which writes no project file). */
export class KeyWait {
  static RETRY = 30_000;
  files = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** changes without the files that wait for the key; again is called once, later, while any wait. */
  hold(dir: string, changes: Change[], again: () => void): Change[] {
    this.files = heldForKey(dir, changes);
    if (!this.files.size) return changes;
    this.timer ??= setTimeout(() => ((this.timer = undefined), again()), KeyWait.RETRY);
    return changes.filter((c) => !this.files.has(c.file));
  }
}
