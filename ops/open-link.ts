// Opening a project from a web address (open_pack url): a .moga file on a site that sends parts of files (trymoga.app's
// samples) is read in pieces: its zip directory, then only the documents, so the project opens while its large media
// are still on the web, noted to come later (media-later.ts). Anything else (a Hub package, a server without ranges,
// a zip MOGA does not read in pieces) is downloaded whole and opened as before.
import crypto from 'node:crypto';
import path from 'node:path';
import { download } from './download.ts';
import { addLater, comesLater, zipEntry, type Later } from './media-later.ts';
import { openFiles, type ProjectEntry } from './projects.ts';

/** An entry of a zip on the web: its local header and data run from start for length bytes. */
export type RemoteEntry = { name: string; method: number; compressed: number; size: number; crc: number; start: number; length: number };

const u16 = (v: DataView, at: number) => v.getUint16(at, true);
const u32 = (v: DataView, at: number) => v.getUint32(at, true);

/** Asks for a stretch of url; null when the server sends the whole file instead (or nothing). A plain bytes=a-b range,
 * so a page on another site may ask without a preflight. */
async function stretch(url: string, start: number, end: number, signal?: AbortSignal): Promise<Uint8Array | null> {
  const r = await fetch(url, { headers: { range: `bytes=${start}-${end}` }, signal });
  if (r.status !== 206) {
    void r.body?.cancel().catch(() => {});
    return null;
  }
  const b = new Uint8Array(await r.arrayBuffer());
  return b.length === end - start + 1 ? b : null;
}

/** How large the file at url is: from a one-byte range's Content-Range (a page on another site reads it only where the
 * server exposes it, as trymoga.app does for its samples), else a HEAD's Content-Length; 0 when neither says. */
async function sizeOf(url: string, signal?: AbortSignal): Promise<number> {
  const r = await fetch(url, { headers: { range: 'bytes=0-0' }, signal }).catch(() => null);
  void r?.body?.cancel().catch(() => {});
  const m = r?.status === 206 ? /\/(\d+)$/.exec(r.headers.get('content-range') ?? '') : null;
  if (m) return Number(m[1]);
  const head = await fetch(url, { method: 'HEAD', signal }).catch(() => null);
  return head?.ok && !head.headers.get('content-encoding') ? Number(head.headers.get('content-length')) || 0 : 0;
}

/** The entries of a zip on the web, read from its directory alone; null when that cannot be done (no size, no ranges,
 * zip64, not a zip). */
export async function remoteZip(url: string, signal?: AbortSignal): Promise<{ entries: RemoteEntry[]; size: number } | null> {
  const size = await sizeOf(url, signal);
  if (!size) return null;
  const tailFrom = Math.max(0, size - 65_557);
  const tail = await stretch(url, tailFrom, size - 1, signal);
  if (!tail) return null;
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--)
    if (u32(tv, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) return null;
  const count = u16(tv, eocd + 10);
  const cdSize = u32(tv, eocd + 12);
  const cdOffset = u32(tv, eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff || cdOffset + cdSize > size) return null;
  const cd =
    cdOffset >= tailFrom ? tail.subarray(cdOffset - tailFrom, cdOffset - tailFrom + cdSize) : await stretch(url, cdOffset, cdOffset + cdSize - 1, signal);
  if (!cd) return null;
  const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const out: Omit<RemoteEntry, 'length'>[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > cd.length || u32(v, at) !== 0x02014b50) return null;
    const nameLen = u16(v, at + 28);
    const e = {
      name: new TextDecoder().decode(cd.subarray(at + 46, at + 46 + nameLen)),
      method: u16(v, at + 10),
      crc: u32(v, at + 16),
      compressed: u32(v, at + 20),
      size: u32(v, at + 24),
      start: u32(v, at + 42),
    };
    if (e.compressed === 0xffffffff || e.size === 0xffffffff || e.start === 0xffffffff) return null;
    out.push(e);
    at += 46 + nameLen + u16(v, at + 30) + u16(v, at + 32);
  }
  // each entry runs to the next one's header (or the directory): its local header and data, whatever extra it carries
  const sorted = [...out].sort((a, b) => a.start - b.start);
  const entries = sorted.map((e, i) => ({ ...e, length: (sorted[i + 1]?.start ?? cdOffset) - e.start }));
  return { entries, size };
}

/** Opens the .moga at url as a new project: its documents now, its large media noted to come later. Null when it cannot
 * be read in pieces (the caller downloads it whole). */
export async function openRemotePack(url: string, o: { name?: string; signal?: AbortSignal } = {}): Promise<(ProjectEntry & { later: number }) | null> {
  const zip = await remoteZip(url, o.signal).catch(() => null);
  if (!zip) return null;
  const { entries } = zip;
  if (!entries.some((e) => e.name === 'moga.json')) throw new Error('not a MOGA project file: it has no moga.json');
  const files = entries.filter((e) => !e.name.endsWith('/'));
  const later = files.filter((e) => comesLater(e.name, e.size));
  const now = files.filter((e) => !later.includes(e));
  // the documents in as few requests as there are runs of them between the media
  const runs: RemoteEntry[][] = [];
  for (const e of now) {
    const last = runs.at(-1)?.at(-1);
    if (last && last.start + last.length === e.start) runs.at(-1)!.push(e);
    else runs.push([e]);
  }
  const got: Record<string, Uint8Array> = {};
  for (const run of runs) {
    const start = run[0].start;
    const length = run.at(-1)!.start + run.at(-1)!.length - start;
    const bytes = await download(url, {
      label: run.length === 1 ? run[0].name : path.basename(new URL(url).pathname),
      range: { start, length },
      key: `link-${crypto.createHash('sha256').update(`${url}#${start}`).digest('hex').slice(0, 32)}`,
      check: (b) => run.forEach((e) => zipEntry(b.subarray(e.start - start, e.start - start + e.length), e, e.size)),
      signal: o.signal,
    });
    for (const e of run) got[e.name] = zipEntry(bytes.subarray(e.start - start, e.start - start + e.length), e, e.size);
  }
  const opened = openFiles(got, o.name, (dir) =>
    addLater(
      dir,
      later.map((e): Later => ({
        path: e.name,
        size: e.size,
        from: { zip: url, start: e.start, length: e.length, method: e.method, compressed: e.compressed, crc: e.crc },
      })),
    ),
  );
  return { ...opened, later: later.length };
}
