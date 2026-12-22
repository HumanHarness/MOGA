// A file fetched by its chunks into a file beside its place (sync.md#large): each chunk comes through download.ts
// (resumed, retried, checked against its name), is opened when sealed (seal.ts openPiece), added to the whole file's
// sha256 and written to the new file; the file is whole only once every chunk is in and the whole hash is the one
// named. Before, every chunk was kept in memory and joined at the end, so a file was held whole, about twice its size
// at the end: gigabytes for one long video. Now at most one chunk (and, sealed, its opened copy) is held per file on
// its way. A fetch that fails or is stopped removes its file, so nothing partial is left. Used for a cloud project's
// or a link's files (cloud-fetch.ts) and for media still to come (media-later.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { download, type Download, type Priority } from './download.ts';
import { CHUNK } from './package-format.ts';
import { openPiece, SEAL_OVERHEAD, type Seal } from './seal.ts';

/** What a file to fetch is: its size, its whole sha256 and its chunks' names in order. */
export type ChunkedFile = { size: number; sha256: string; chunks: string[] };

/** Where a file's chunks come from: their address on a Hub, how they are asked for, and the key download.ts keeps a
 * cut chunk's part under. */
export type ChunkSource = { url: (chunk: string) => string; key: (chunk: string) => string; headers?: Record<string, string> };

export type FetchOptions = {
  seal?: Seal | null;
  signal?: AbortSignal;
  priority?: Priority;
  onProgress?: (d: Download) => void;
  /** each new byte of the chunks as it comes (a large file moves a bar while it downloads, not only once it is in) */
  onBytes?: (n: number) => void;
  /** the download's label and the project it is listed under (downloads) */
  label?: string;
  project?: string;
};

/** The most of a file its fetch holds in memory at once: one chunk as it came (a sealed one is opened into a copy of
 * it, a moment). What a bound on downloads in memory counts (cloud-parallel.ts openTuning.budget, liveDownloads). */
export const inMemory = (size: number) => Math.min(size, CHUNK + SEAL_OVERHEAD);

/** Fetches f into `into`, a new file (a temporary one beside the file's place), a chunk at a time, each opened when
 * sealed and the whole checked against f's sha256. Throws, leaving nothing at `into`, when a chunk does not come, does
 * not open, or the whole is not f. */
export async function fetchTo(into: string, rel: string, f: ChunkedFile, from: ChunkSource, o: FetchOptions = {}): Promise<void> {
  o.signal?.throwIfAborted();
  fs.mkdirSync(path.dirname(into), { recursive: true });
  const fd = fs.openSync(into, 'wx');
  let whole = false;
  try {
    const hash = crypto.createHash('sha256');
    let at = 0;
    for (const [i, c] of f.chunks.entries()) {
      let seen = 0;
      const heard = (d: Download) => {
        o.onProgress?.(d);
        if (d.received > seen) o.onBytes?.(d.received - seen);
        seen = Math.max(seen, d.received);
      };
      const got = await download(from.url(c), {
        label: o.label ?? rel,
        ...(o.project ? { project: o.project } : {}),
        ...(from.headers ? { headers: from.headers } : {}),
        priority: o.priority,
        sha256: c,
        key: from.key(c),
        maxBytes: CHUNK + SEAL_OVERHEAD,
        ...(o.onProgress || o.onBytes ? { onProgress: heard } : {}),
        ...(o.signal ? { signal: o.signal } : {}),
      });
      o.signal?.throwIfAborted();
      const plain = openPiece(got, i, Math.max(0, Math.min(CHUNK, f.size - i * CHUNK)), f, o.seal, rel);
      hash.update(plain);
      for (let done = 0; done < plain.length;) done += fs.writeSync(fd, plain, done, plain.length - done, at + done);
      at += plain.length;
    }
    // a file of no bytes has no chunks to check
    if (f.size && (at !== f.size || 'sha256-' + hash.digest('hex') !== f.sha256)) throw new Error(`${rel} did not arrive whole; open it again`);
    // on the disk before the rename points the file at it: a power cut then leaves the old file, never an empty one
    fs.fsyncSync(fd);
    whole = true;
  } finally {
    fs.closeSync(fd);
    if (!whole) fs.rmSync(into, { force: true });
  }
}
