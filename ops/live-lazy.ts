// A lazy copy's files left in the cloud (the web version, short of storage; sync.md#media-quota): brought when played
// or exported, let go only while the bytes here are the very ones the room names. Live sync's copy (ops/live-copy.ts)
// keeps the maps; this is what it does with them.
import fs from 'node:fs';
import path from 'node:path';
import { isBytes, type Bytes, type Files, type Origin } from '../core/sync-patch.ts';
import { needsProjectFiles } from './sync-kinds.ts';
import { liveFile } from './live-files.ts';
import { holds } from './live-sealed.ts';
import type { Cached } from './cloud.ts';
import type { MediaMover } from './live-options.ts';

/** What of the copy the lazy files use. */
export type LazyHost = {
  /** its folder, how it moves media (lazy: left in the cloud until asked), the project as the room has it */
  copy: () => readonly [dir: string, media: MediaMover | undefined, shadow: Files | null];
  /** files left in the cloud and on their way here (the room's pointer for each), changed here, hashed here */
  maps: () => { away: Map<string, Bytes>; fetching: Map<string, Bytes>; dirty: ReadonlySet<string>; hashes: Record<string, Cached> };
  /** under the project's lock */
  lock: <T>(fn: () => T) => Promise<T>;
  fetch: (rel: string, want: Bytes, from: Origin | undefined | null) => Promise<void>;
  /** while on, what is written is the room's, not a change here */
  writing: (on: boolean) => void;
  emit: () => void;
};

/** Gets a file a lazy copy left in the cloud (to play or export it); true once it is here. */
export async function bring(h: LazyHost, rel: string): Promise<boolean> {
  const [dir, media] = h.copy();
  const { away, fetching } = h.maps();
  const want = away.get(rel) ?? fetching.get(rel);
  if (want && media) {
    away.delete(rel);
    await h.fetch(rel, want, fetching.has(rel) ? undefined : null);
  }
  return fs.existsSync(path.join(dir, rel));
}

/** Leaves a file the room changed in the cloud until asked, when this copy is lazy, and drops the version here (at): read
 * back, it would be taken for a change here. False when it is to be fetched. */
export function leave(h: LazyHost, rel: string, want: Bytes, at: string): boolean {
  if (!h.copy()[1]?.lazy || needsProjectFiles(rel)) return false;
  h.maps().away.set(rel, want);
  fs.rmSync(at, { force: true });
  return true;
}

/** Lets a file go from this device, a lazy copy's: only while its bytes here are the very ones the room names, which
 * the cloud has whole (sync.md#media-quota, MediaQuota.tla BEvicts), and nothing here changed it since. Then it is left
 * in the cloud as another device's file is, and brought again when played. True when it went. */
export async function evict(h: LazyHost, rel: string): Promise<boolean> {
  if (!h.copy()[1]?.lazy || !h.copy()[2] || needsProjectFiles(rel)) return false;
  return h.lock(() => {
    const [dir, , shadow] = h.copy();
    const { away, fetching, dirty, hashes } = h.maps();
    const want = shadow?.[rel];
    const p = liveFile(dir, rel);
    if (!p || !isBytes(want) || dirty.has(rel) || fetching.has(rel) || !fs.existsSync(p)) return false;
    if (!holds(dir, rel, hashes, want)) return false;
    away.set(rel, want);
    h.writing(true);
    try {
      fs.rmSync(p, { force: true });
    } finally {
      h.writing(false);
    }
    h.emit();
    return true;
  });
}
