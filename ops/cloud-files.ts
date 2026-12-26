// What a cloud open or pull knows of the files it writes (ops/cloud.ts): which of them are the same bytes, fetched once,
// and their hashes, kept so the folder's next look does not read them again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { checkedPath } from './branch-migrate.ts';
import { inMemory } from './cloud-fetch.ts';
import { liveDownloads } from './cloud-parallel.ts';
import { sealOf } from './seal.ts';

export type ManifestFile = { size: number; sha256: string; chunks: string[] };
/** sealed: the sealing its chunks were named under (seal.ts Seal id); none when they are its plain pieces. */
export type Cached = { size: number; mtimeMs: number; sha256: string; chunks: string[]; sealed?: string };

/** Whether a file goes to the Hub sealed in a sealed project: all but moga.json, which says how the rest is sealed. */
export const sealable = (rel: string) => rel !== 'moga.json';

/** Files grouped by their bytes, in order: each group is fetched once and written to every path in it. A project holds
 * the same bytes under several names (each source file again in its version history and its branches' object store, a
 * clip imported twice): fetched per path, a large project's open downloaded a chunk up to three times. */
export function byBytes<T>(files: T[], bytesOf: (x: T) => { sha256: string; chunks: string[] }): T[][] {
  const groups = new Map<string, T[]>();
  for (const x of files) {
    const b = bytesOf(x);
    const key = b.sha256 + ' ' + b.chunks.join(' ');
    const g = groups.get(key);
    if (g) g.push(x);
    else groups.set(key, [x]);
  }
  return [...groups.values()];
}

/** The hash cache of files just written as the snapshot names them, so the first look at the folder (auto sync's
 * changesHere, the next save) reads none of them again: before, an opened project's cache was empty, and that look read
 * every byte of every file once more (a second's work for each 500 MB on a fast disk, minutes on a slow one). Its stamp is
 * the file's on disk now. A sealed file is left out: its chunks are named by this device's sealing only when it is the
 * one that saved it, so it is measured once more instead. */
export function written(dir: string, files: [string, ManifestFile][], cache: Record<string, Cached> = {}): Record<string, Cached> {
  const seal = sealOf(dir);
  for (const [rel, f] of files) {
    if (seal && sealable(rel)) continue;
    try {
      const st = fs.statSync(checkedPath(dir, ...rel.split('/')));
      if (st.isFile() && st.size === f.size) cache[rel] = { size: f.size, mtimeMs: st.mtimeMs, sha256: f.sha256, chunks: f.chunks };
    } catch {
      // not here (a file still to come): measured when it is
    }
  }
  return cache;
}

/** How much of a file hereAlready reads at a time: the event loop runs between pieces. A setting, so a test can see
 * that a file is read in pieces. */
export const hashRead = { bytes: 1 << 20 };

/** Whether the file at rel already holds exactly f (its size, then its sha256): a live copy started again asks once
 * more for files its last run had already put in place (its record of what was on its way is from before), and
 * downloaded each of them again. The file is read and hashed a piece at a time, into one reused piece: read whole and
 * hashed at once, a file of a few GB held the event loop for seconds and as many bytes in memory, and one past 2 GiB
 * could not be read whole at all, so it was fetched again. */
export async function hereAlready(dir: string, rel: string, f: ManifestFile): Promise<boolean> {
  let file: fs.promises.FileHandle | undefined;
  try {
    const abs = checkedPath(dir, ...rel.split('/'));
    if ((await fs.promises.stat(abs)).size !== f.size) return false;
    file = await fs.promises.open(abs, 'r');
    const piece = Buffer.allocUnsafe(Math.min(hashRead.bytes, f.size));
    const hash = crypto.createHash('sha256');
    for (let at = 0; at < f.size;) {
      const { bytesRead } = await file.read(piece, 0, Math.min(piece.length, f.size - at), at);
      if (!bytesRead) return false; // shorter now: being written
      hash.update(piece.subarray(0, bytesRead));
      at += bytesRead;
    }
    return 'sha256-' + hash.digest('hex') === f.sha256;
  } catch {
    return false;
  } finally {
    await file?.close().catch(() => {});
  }
}

/** A live copy's download of the file at rel into `into` (live-sync.ts hubMedia), within every live copy's bound in
 * this process (cloud-parallel.ts liveDownloads), counted by what it holds in memory (one chunk, cloud-fetch.ts
 * inMemory): 'here' when the file in place already holds f, and nothing is written. */
export const liveDownload = (
  dir: string | undefined,
  rel: string,
  f: ManifestFile,
  fetch: () => Promise<void>,
  halted?: () => boolean,
): Promise<'fetched' | 'here'> =>
  liveDownloads(inMemory(f.size), async () => (dir && (await hereAlready(dir, rel, f)) ? 'here' : (await fetch(), 'fetched')), halted);

export const COMMITS = 'history/commits.jsonl';
/** The version history is one line per change, only ever added to: a pull keeps this folder's lines and adds the cloud's. */
export function bothLogs(mine: Uint8Array, theirs: Uint8Array): Uint8Array {
  const lines = (b: Uint8Array) => new TextDecoder().decode(b).split('\n').filter(Boolean);
  const have = new Set(lines(theirs));
  return new TextEncoder().encode([...lines(theirs), ...lines(mine).filter((l) => !have.has(l))].join('\n') + '\n');
}
