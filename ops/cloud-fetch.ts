// A cloud project's or a public link's file fetched by its chunks (sync.md#large): a cloud open, a pull, a public link
// and a live copy bring a file this way, a chunk at a time into a temporary file beside its place (chunk-fetch.ts),
// moved into place by a rename once whole. A killed process's temporary file is swept with every other
// (core/atomic-temp.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fetchTo, type ChunkedFile, type ChunkSource, type FetchOptions } from './chunk-fetch.ts';
import { download } from './download.ts';
import { authed, hubUrl } from './hub-session.ts';
import { CHUNK } from './package-format.ts';
import { openPiece, SEAL_OVERHEAD } from './seal.ts';
import { renameWhenFree, tempBeside } from './write-atomic.ts';

export { fetchTo, inMemory, type ChunkedFile, type ChunkSource, type FetchOptions } from './chunk-fetch.ts';

/** A cloud project's chunks (`project`), or a public link's (`share=<token>`), read as the person signed in. */
export const hubChunks = (project: string): ChunkSource => ({
  url: (c) => `${hubUrl()}/v1/chunks/${c}?${project.startsWith('share=') ? project : `project=${project}`}`,
  key: (c) => `cloud-${c.slice(7, 39)}`,
  headers: authed(),
});

/** One file of a cloud project (or `share=<token>`'s link) fetched into `into`, as fetchTo. */
export const fetchFile = (project: string, rel: string, f: ChunkedFile, into: string, o: FetchOptions = {}) => fetchTo(into, rel, f, hubChunks(project), o);

/** Fetches f once and puts it at every path of `to` (the same bytes under several names), each replaced whole by a
 * rename; nothing at any of them when the fetch fails. */
export async function fetchPlaced(to: string[], rel: string, f: ChunkedFile, from: ChunkSource, o: FetchOptions = {}): Promise<void> {
  const tmp = tempBeside(to[0]!);
  await fetchTo(tmp, rel, f, from, o);
  try {
    o.signal?.throwIfAborted();
    for (const p of to.slice(1)) placeCopy(tmp, p);
    renameWhenFree(tmp, to[0]!);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** A copy of the file at `from` put at `to` whole: copied beside it, then renamed over it. */
function placeCopy(from: string, to: string) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const tmp = tempBeside(to);
  try {
    fs.copyFileSync(from, tmp);
    renameWhenFree(tmp, to);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** A small file's bytes (moga.json, read before the project is written: whether it is sealed), at most one chunk. */
export async function fetchSmall(project: string, rel: string, f: ChunkedFile, o: FetchOptions = {}): Promise<Uint8Array> {
  if (f.size > CHUNK) throw new Error(`${rel} is too large to read at once`);
  if (!f.size) return new Uint8Array();
  const from = hubChunks(project);
  const c = f.chunks[0]!;
  const got = await download(from.url(c), {
    label: rel,
    headers: from.headers,
    sha256: c,
    key: from.key(c),
    maxBytes: CHUNK + SEAL_OVERHEAD,
    ...(o.signal ? { signal: o.signal } : {}),
  });
  const plain = openPiece(got, 0, f.size, f, o.seal, rel);
  if (f.chunks.length !== 1 || 'sha256-' + crypto.createHash('sha256').update(plain).digest('hex') !== f.sha256)
    throw new Error(`${rel} did not arrive whole; open it again`);
  return plain;
}
