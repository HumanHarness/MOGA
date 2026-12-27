// ops/export-run.ts in the tab: an unfinished export's folder is in browser storage as any file of the project is, so
// another tab, or this one opened again, finds its parts there. What differs from the desktop is here: who is writing an
// export (a lock the browser lets go of when its tab ends), whether a file is as it was, and how much room there is.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { coded } from '../../core/error-code.ts';
import { stamp, type Stamp } from '../../ops/export-run.ts';
import { canBack } from './made-in-storage.ts';
import { inStorage } from './node/handles.ts';
import { opfs, TMP } from './opfs-dir.ts';

const lockOf = (id: string) => `moga-export-${id}`;

/** Runs `fn` with the export held: no other tab goes on with it, or removes it, until it is over or this tab ends. */
export function holdExport<A>(id: string, fn: () => Promise<A>): Promise<A> {
  return navigator.locks.request(lockOf(id), { ifAvailable: true }, (lock) => {
    if (!lock) throw coded('export/busy', {}, 'this export is already being written in this browser: wait for it, or export to another file');
    return fn();
  }) as Promise<A>;
}
/** Which exports a tab of this browser is writing now. */
export async function exportsHeld(): Promise<(id: string) => boolean> {
  const held = new Set((await navigator.locks.query()).held?.map((l) => l.name));
  return (id) => held.has(lockOf(id));
}

/** A file as it is now, to be told from the same file in a later visit. One read from storage through its handle has
 * the time storage gave it. One held in memory has the time it was written there, another than the one it is read back
 * with after a reload, so it is known by what it holds. `was`: the stamp to compare with, whose way is kept. */
export function stampHere(file: string, was?: Stamp): Stamp {
  const { size, mtimeMs } = stamp(file);
  if (size < 0) return { file, size };
  if (was ? was.digest === undefined : inStorage(file)) return { file, size, mtimeMs };
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const piece = new Uint8Array(4 << 20);
    for (let at = 0, n; (n = fs.readSync(fd, piece, 0, piece.length, at)) > 0; at += n) hash.update(piece.slice(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return { file, size, digest: hash.digest('hex') as string };
}

type Sized = { truncate(size: number): void; close(): void };
/** How many of `bytes` this site can still store. The browser is asked for them, in a file that goes again at once:
 * `navigator.storage.estimate` does not say, as Chrome answers 10 GiB whatever there is (or less than that on a small
 * disk), so that a page cannot tell a private window by it. All of them where it cannot be asked. */
export async function storable(bytes: number): Promise<number> {
  if (!bytes || !canBack()) return bytes;
  const name = `.room.${crypto.randomUUID()}${TMP}`;
  let dir: FileSystemDirectoryHandle;
  let h: Sized;
  try {
    dir = await opfs();
    h = await ((await dir.getFileHandle(name, { create: true })) as unknown as { createSyncAccessHandle(): Promise<Sized> }).createSyncAccessHandle();
  } catch {
    return bytes; // no storage this visit: the film is made in memory
  }
  const fits = (n: number) => {
    try {
      h.truncate(n);
      return true;
    } catch {
      return false;
    }
  };
  try {
    if (fits(bytes)) return bytes;
    let [least, most] = [0, bytes];
    while (most - least > bytes / 256) {
      const half = Math.floor((least + most) / 2);
      if (fits(half)) least = half;
      else most = half;
    }
    return least;
  } finally {
    h.close();
    await dir.removeEntry(name).catch(() => {});
  }
}
