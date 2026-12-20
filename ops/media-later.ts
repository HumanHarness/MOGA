// Media that come after their project (FR1): every project that opens by a download (a sample's .moga file on
// trymoga.app, a project package from MOGA Hub, one's own cloud project, a public link) opens as soon as its documents
// are in, and its large media (video, sound, big pictures) download afterwards, one file at a time, each with its own
// progress, while the person already looks around.
//   - which files: under media/ and at least LATER_MIN bytes; everything else (documents, history, small pictures)
//     comes with the project.
//   - the list: library/media-later.json, each file with where its bytes are (a stretch of a .moga file on the web,
//     or a Hub project's, package's or public link's chunks). It travels with the project when packed, so a copy packed
//     before they arrived still finds them; it is this copy's own to live sync (sync-kinds.ts).
//   - not there is not deleted: a file still to come whose bytes are on the Hub stands in for the file, by its hash and
//     chunks (`pointer`), wherever the project is compared with the cloud (cloud.ts manifestOf, live-copy.ts read), so a
//     cloud save names it and live sync never sends it as removed. Once the cloud changes or removes it, it leaves the
//     list (`dropLater`) and a download still on its way is not written.
//   - fetch_media downloads them (all, or one by path) through download.ts: resumed, retried, checked, cancellable,
//     each listed in downloads as later:<path> so the Studio's library shows its bar.
import type { FetchedMedia } from '../core/library.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'fflate';
import { download, downloadGroup, type Download, type Priority } from './download.ts';
import { authed } from './hub-session.ts';
import { trySealOf } from './seal.ts';
import { fetchTo } from './chunk-fetch.ts';
import { renameWhenFree, tempBeside } from './write-atomic.ts';

/** Files under media/ this size or larger come after the project. */
export const LATER_MIN = 256 * 1024;
export const comesLater = (rel: string, size: number) => rel.startsWith('media/') && size >= LATER_MIN;

/** Where a file's bytes are: a stored or deflated entry of a zip on the web (its local header and data, start and
 * length in the zip), a MOGA Hub project's file, or a media file of a bundle on the Hub (their pieces). */
export type LaterSource =
  | { zip: string; start: number; length: number; method: number; compressed: number; crc: number }
  | { cloud: string; hub: string; sha256: string; chunks: string[] }
  | { package: string; hub: string; sha256: string; chunks: string[] }
  | { share: string; hub: string; sha256: string; chunks: string[] };
export type Later = { path: string; size: number; from: LaterSource };

const listFile = (dir: string) => path.join(dir, 'library', 'media-later.json');

/** The files still to come into this project. */
export function mediaLater(dir: string): Later[] {
  try {
    const all = JSON.parse(fs.readFileSync(listFile(dir), 'utf8')) as Later[];
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}
function save(dir: string, list: Later[]) {
  if (!list.length) return fs.rmSync(listFile(dir), { force: true });
  fs.mkdirSync(path.dirname(listFile(dir)), { recursive: true });
  fs.writeFileSync(listFile(dir), JSON.stringify(list, null, 2) + '\n');
}
/** Notes files that come after the project (its opener wrote everything else). */
export function addLater(dir: string, items: Later[]) {
  const have = mediaLater(dir).filter((x) => !items.some((i) => i.path === x.path));
  save(dir, [...have, ...items]);
}

/** Takes a file off the list to come (one replaced by another before it came). */
export function dropLater(dir: string, rel: string) {
  const all = mediaLater(dir);
  if (all.some((x) => x.path === rel))
    save(
      dir,
      all.filter((x) => x.path !== rel),
    );
}

/** The file as the cloud names it ({ size, sha256, chunks }, the hash `sha256-<hex>`) when its bytes are on the Hub;
 * null for a stretch of a file on the web, which no cloud save can name. */
export function pointer(x: Later): { size: number; sha256: string; chunks: string[] } | null {
  if ('zip' in x.from) return null;
  return { size: x.size, sha256: `sha256-${x.from.sha256.replace(/^sha256-/, '')}`, chunks: [...x.from.chunks] };
}

/** The files still to come that are not here, by path, each as the cloud names it (pointer); a stretch of a file on the
 * web is left out. */
export function comingPointers(dir: string): Map<string, { size: number; sha256: string; chunks: string[] }> {
  const out = new Map<string, { size: number; sha256: string; chunks: string[] }>();
  for (const x of mediaLater(dir)) {
    const p = pointer(x);
    if (p && !fs.existsSync(path.join(dir, ...x.path.split('/')))) out.set(x.path, p);
  }
  return out;
}

/** One file still to come and not here, as the cloud names it (pointer); undefined otherwise. */
export function comingPointer(dir: string, rel: string): { size: number; sha256: string; chunks: string[] } | undefined {
  const x = mediaLater(dir).find((y) => y.path === rel);
  return (x && !fs.existsSync(path.join(dir, ...rel.split('/'))) && pointer(x)) || undefined;
}

/** What a file is, by its extension (as import_file says it). */
export function kindOf(rel: string): 'video' | 'audio' | 'image' {
  const ext = rel.split('.').pop()?.toLowerCase() ?? '';
  if (/^(mp4|mov|webm|m4v|mkv|mxf)$/.test(ext)) return 'video';
  if (/^(mp3|wav|m4a|aac|ogg|flac)$/.test(ext)) return 'audio';
  return 'image';
}

/** The key a file's download is listed by (downloads: url), which the Studio follows. */
export const laterKey = (rel: string) => `later:${rel}`;

/** Downloads the files still to come (only `only` when given) into the project, one after another; a file is written
 * whole or not at all, and leaves the list once it is in. Returns what came in. */
export async function fetchLater(
  dir: string,
  o: { only?: string; background?: boolean; signal?: AbortSignal; onProgress?: (d: Download) => void } = {},
): Promise<FetchedMedia[]> {
  const todo = mediaLater(dir).filter((x) => !o.only || x.path === o.only);
  if (o.only && !todo.length && !fs.existsSync(path.join(dir, ...o.only.split('/'))))
    throw new Error(`${o.only} is not coming into this project (fetch_media lists what is)`);
  const got: FetchedMedia[] = [];
  // still listed, as it was: live sync may have brought another version of it, or removed it, meanwhile
  const listed = (x: Later) => mediaLater(dir).some((y) => y.path === x.path && JSON.stringify(y.from) === JSON.stringify(x.from));
  for (const x of todo) {
    if (!listed(x)) continue;
    const f = path.join(dir, ...x.path.split('/'));
    if (!path.resolve(f).startsWith(path.resolve(dir) + path.sep) || x.path.split('/').includes('..')) throw new Error(`${x.path} is outside the project`);
    const name = x.path.split('/').pop()!;
    const group = downloadGroup(laterKey(x.path), name, x.size, { project: path.resolve(dir), signal: o.signal, onProgress: o.onProgress });
    // written beside its place a chunk at a time (cloud-fetch.ts), never held whole, and moved in once whole
    const tmp = tempBeside(f);
    try {
      await fetchInto(tmp, x, name, path.resolve(dir), group, o.only && !o.background ? 'now' : 'later');
      group.signal.throwIfAborted();
      if (!listed(x)) {
        fs.rmSync(tmp, { force: true });
        group.end();
        continue;
      }
      renameWhenFree(tmp, f);
      save(
        dir,
        mediaLater(dir).filter((y) => y.path !== x.path),
      );
      group.end();
      got.push({ kind: kindOf(x.path), name, path: x.path });
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      group.end(e);
      throw e;
    }
  }
  return got;
}

/** Fetches x into tmp, a new file beside its place: a zip entry (at most a package's size) whole, cloud chunks one at a
 * time. */
async function fetchInto(tmp: string, x: Later, label: string, project: string, group: ReturnType<typeof downloadGroup>, priority: Priority): Promise<void> {
  const { signal, add, childStatus } = group;
  const s = x.from;
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  if ('zip' in s) {
    let seen = 0;
    const heard = (d: Download) => {
      childStatus(d.status);
      if (d.received > seen) add(Math.round(((d.received - seen) * x.size) / s.length));
      seen = Math.max(seen, d.received);
    };
    const raw = await download(s.zip, {
      label,
      project,
      range: { start: s.start, length: s.length },
      key: `later-${crypto.createHash('sha256').update(`${s.zip}#${s.start}`).digest('hex').slice(0, 32)}`,
      check: (b) => void zipEntry(b, s, x.size),
      onProgress: heard,
      signal,
      priority,
    });
    return fs.writeFileSync(tmp, zipEntry(raw, s, x.size), { flag: 'wx' });
  }
  const query =
    'cloud' in s
      ? `project=${encodeURIComponent(s.cloud)}`
      : 'share' in s
        ? `share=${encodeURIComponent(s.share)}`
        : `package=${encodeURIComponent(s.package)}`;
  await fetchTo(
    tmp,
    x.path,
    { size: x.size, sha256: `sha256-${s.sha256.replace(/^sha256-/, '')}`, chunks: s.chunks },
    {
      url: (c) => `${s.hub}/v1/chunks/${c}?${query}`,
      key: (c) => `${'package' in s ? 'hub' : 'cloud'}-${c.slice(7, 39)}`,
      // one's own cloud project is read as oneself
      ...('cloud' in s ? { headers: authed() } : {}),
    },
    // one's own end-to-end encrypted project's chunks come sealed (seal.ts); plain ones are taken as they are
    { label, project, signal, priority, onProgress: (d) => childStatus(d.status), onBytes: add, seal: 'cloud' in s ? trySealOf(project) : null },
  );
}

/** A zip entry's bytes from its local header and data: unpacked and checked against its size and CRC. */
export function zipEntry(raw: Uint8Array, s: { method: number; compressed: number; crc: number }, size: number): Uint8Array {
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw.length < 30 || v.getUint32(0, true) !== 0x04034b50) throw new Error('not a zip entry');
  const at = 30 + v.getUint16(26, true) + v.getUint16(28, true);
  const data = raw.subarray(at, at + s.compressed);
  if (data.length !== s.compressed) throw new Error('the zip entry is cut short');
  const out = s.method === 0 ? data : s.method === 8 ? inflateSync(data, { out: new Uint8Array(size) }) : null;
  if (!out) throw new Error(`a zip entry packed in a way MOGA does not read (method ${s.method})`);
  if (out.length !== size || crc32(out) !== s.crc >>> 0) throw new Error('the zip entry is damaged');
  return out;
}

let table: Uint32Array | null = null;
export function crc32(b: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
