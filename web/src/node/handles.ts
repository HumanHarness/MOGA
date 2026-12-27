// Media files whose bytes are in browser storage, not in memory (docs: "Web engine in a worker"). In the engine's
// worker a media file's OPFS sync access handle is opened ahead (opening one is async; reading through it is not) and
// kept here; its file in the in-memory file system stays as an empty stand-in with the file's time, so listings and
// existsSync are unchanged, and every read of it goes to the handle. A file with no handle is read from memory as
// before. Writing, renaming or removing the file lets its handle go (store.ts closes it first, then writes to OPFS).
import { Buffer } from 'buffer';
import type { Volume } from 'memfs';
import { Readable } from 'stream';

/** The part of a FileSystemSyncAccessHandle the reads use. */
export type ByteSource = { getSize(): number; read(into: Uint8Array, at: { at: number }): number; close(): void };
/** Bytes read a range at a time from storage, asynchronously (a baked second: web/src/store.ts keepCold); no handle
 * is held open. */
export type ColdSource = (lo: number, hi: number) => Promise<Uint8Array>;
const cold = new Map<string, ColdSource>();

/** Whether a file is only read asynchronously, no handle held on it. */
export const isCold = (path: string) => cold.has(path);

/** A file only read asynchronously, by range (readRange), its bytes left in storage: its size and time stay as they
 * were; a synchronous read of it throws (nothing reads baked seconds that way). */
export function backCold(vol: Volume, path: string, size: number, read: ColdSource) {
  const unread = () => {
    throw Object.assign(new Error(`${path} is read from storage asynchronously (readRange)`), { code: 'ENOTSUP' });
  };
  backWith(vol, path, { getSize: () => size, read: unread, close: () => void cold.delete(path) });
  cold.set(path, read);
}

/** Bytes lo..hi (inclusive) of a file, wherever they are: storage for a cold file, its handle, or memory. */
export async function readRange(fs: { readFileSync(p: string): unknown }, path: string, lo: number, hi: number): Promise<Uint8Array> {
  const c = cold.get(path);
  if (c) {
    used(path);
    return c(lo, hi);
  }
  const all = fs.readFileSync(path) as Uint8Array;
  return all.subarray(lo, hi + 1);
}

const handles = new Map<string, { src: ByteSource; mtimeMs: number }>();
/** Descriptors handed out for handle-backed files: well above memfs's own (which count up from a few). */
const fds = new Map<number, { path: string; pos: number }>();
let nextFd = 1 << 24;

/** When each handle-backed file was last read (ms): the storage budget lets the longest unread go first (budget.ts). */
const usedAt = new Map<string, number>();
const used = (k: string) => usedAt.set(k, Date.now());
/** When a file was last read through its handle, or undefined when it has not been since it was opened. */
export const lastRead = (p: string) => usedAt.get(p);

const norm = (p: unknown) => (typeof p === 'string' ? p : p instanceof URL ? p.pathname : Buffer.isBuffer(p) ? p.toString() : null);
/** Folders and files linked to another (symlinkSync), which a throwaway project's media are (ops/json-as-tsx.ts): a
 * read through the link goes to the handle of the file it leads to. */
const links = new Map<string, string>();
export const follow = (k: string) => {
  for (const [at, to] of links) if (k === at || k.startsWith(at + '/')) return to + k.slice(at.length);
  return k;
};
export const handleOf = (p: unknown) => {
  const k = norm(p);
  return k === null ? undefined : handles.get(links.size ? follow(k) : k);
};

/**
 * Reads of `path` go to `src` from now on, and its bytes leave memory: the file stays, empty, with its time. A file
 * that is not there, or a folder, is refused. Closes any handle the path had.
 */
export function backWith(vol: Volume, path: string, src: ByteSource) {
  const st = vol.statSync(path);
  if (!st.isFile()) throw new Error(`${path} is not a file`);
  forget(path);
  handles.set(path, { src, mtimeMs: st.mtimeMs });
  // a new empty file in its place, not the same one cut short: a read already open on it (a video streamed to the
  // preview) goes on reading the bytes it opened
  vol.unlinkSync(path);
  vol.writeFileSync(path, '', { mode: st.mode });
  vol.utimesSync(path, st.atime, st.mtime);
}

/** Whether a path's bytes are in storage, not in memory: the path itself, not a link to one that is. */
export const inStorage = (path: string) => handles.has(path);

/** Lets a path's handle go (it was written, renamed or removed): reads of it go to memory again. */
export function forget(path: unknown) {
  const k = norm(path);
  if (k === null) return;
  // removing a link lets the link go, not the handle of what it leads to
  for (const at of links.keys()) if (at === k || at.startsWith(k + '/')) links.delete(at);
  for (const [p, h] of handles) {
    if (p === k || p.startsWith(k + '/')) {
      h.src.close();
      handles.delete(p);
      usedAt.delete(p);
    }
  }
}

/** A handle-backed file's bytes put back in memory, its handle let go. */
function intoMemory(vol: Volume, p: string) {
  const h = handles.get(p);
  if (!h) return;
  const b = readAll(h.src);
  forget(p);
  vol.writeFileSync(p, b);
  const t = new Date(h.mtimeMs);
  vol.utimesSync(p, t, t);
}

/** Every path with a handle, for closing them all (a project closed). */
export const backed = () => [...handles.keys()];

function readAll(src: ByteSource): Buffer {
  const out = Buffer.alloc(src.getSize());
  let at = 0;
  while (at < out.length) {
    const n = src.read(out.subarray(at), { at });
    if (n <= 0) break;
    at += n;
  }
  return at === out.length ? out : out.subarray(0, at);
}

/** Wraps fs's calls so a handle-backed file reads from its handle. `fs` is memfs's, as fs.ts makes it. */
export function routeReads(fs: any, vol: Volume) {
  const orig = (name: string) => fs[name].bind(fs);
  const statOf = (st: any, h: { src: ByteSource; mtimeMs: number }) => Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: h.src.getSize() });

  const readFileSync = orig('readFileSync');
  fs.readFileSync = (p: unknown, o?: unknown) => {
    const h = handleOf(p);
    if (!h) return readFileSync(p, o);
    used(follow(norm(p)!));
    const b = readAll(h.src);
    const enc = typeof o === 'string' ? o : (o as { encoding?: string } | undefined)?.encoding;
    return enc ? b.toString(enc as BufferEncoding) : b;
  };
  for (const name of ['statSync', 'lstatSync']) {
    const f = orig(name);
    fs[name] = (p: unknown, o?: unknown) => {
      const st = f(p, o);
      const h = st && handleOf(p);
      return h ? statOf(st, h) : st;
    };
  }
  const symlinkSync = orig('symlinkSync');
  fs.symlinkSync = (to: unknown, at: unknown, type?: unknown) => {
    symlinkSync(to, at, type);
    links.set(norm(at)!, norm(to)!);
  };
  const openSync = orig('openSync');
  fs.openSync = (p: unknown, flags: unknown = 'r', mode?: unknown) => {
    const n = norm(p);
    const k = n === null ? n : follow(n);
    if (k !== null && handles.has(k)) {
      if (flags !== 'r' && flags !== 0) {
        // opened to write: the bytes are written to memory, and go to OPFS with the next mirror
        forget(k);
        return openSync(p, flags, mode);
      }
      const fd = nextFd++;
      fds.set(fd, { path: k, pos: 0 });
      return fd;
    }
    return openSync(p, flags, mode);
  };
  const readSync = orig('readSync');
  fs.readSync = (fd: number, buf: Uint8Array, a?: any, b?: any, c?: any) => {
    const f = fds.get(fd);
    if (!f) return readSync(fd, buf, a, b, c);
    // (fd, buf, offset, length, position) or (fd, buf, { offset, length, position })
    const o = a !== null && typeof a === 'object' ? a : { offset: a, length: b, position: c };
    const offset = o.offset ?? 0;
    const length = o.length ?? buf.byteLength - offset;
    const at = o.position === null || o.position === undefined || o.position < 0 ? f.pos : Number(o.position);
    const h = handles.get(f.path);
    if (!h) throw Object.assign(new Error(`EBADF: ${f.path} let go while open`), { code: 'EBADF' });
    used(f.path);
    const n = h.src.read(new Uint8Array(buf.buffer, buf.byteOffset + offset, length), { at });
    if (o.position === null || o.position === undefined || o.position < 0) f.pos += n;
    return n;
  };
  const fstatSync = orig('fstatSync');
  fs.fstatSync = (fd: number, o?: unknown) => {
    const f = fds.get(fd);
    if (!f) return fstatSync(fd, o);
    return fs.statSync(f.path);
  };
  const closeSync = orig('closeSync');
  fs.closeSync = (fd: number) => (fds.delete(fd) ? undefined : closeSync(fd));
  // a copy carries the bytes, not the stand-in
  const copyFileSync = orig('copyFileSync');
  fs.copyFileSync = (from: unknown, to: unknown, mode?: unknown) => {
    const h = handleOf(from);
    if (!h) return copyFileSync(from, to, mode);
    forget(to);
    vol.writeFileSync(norm(to)!, readAll(h.src));
  };
  const cpSync = orig('cpSync');
  fs.cpSync = (from: unknown, to: unknown, o?: unknown) => {
    cpSync(from, to, o);
    const a = norm(from)!,
      b = norm(to)!;
    for (const p of backed()) if (p === a || p.startsWith(a + '/')) vol.writeFileSync(b + p.slice(a.length), readAll(handles.get(p)!.src));
  };
  // a file moved takes its bytes into memory first: its stored copy (which the handle reads) is removed from storage
  // when the move is mirrored, and storage refuses to remove a file a handle holds open
  const renameSync = orig('renameSync');
  fs.renameSync = (from: unknown, to: unknown) => {
    const a = norm(from)!;
    for (const p of backed()) if (p === a || p.startsWith(a + '/')) intoMemory(vol, p);
    forget(to);
    renameSync(from, to);
  };
  // a whole file streamed (a video sent to the preview): read a piece at a time from the handle
  const createReadStream = orig('createReadStream');
  fs.createReadStream = (p: unknown, o?: { start?: number; end?: number; highWaterMark?: number } | string) => {
    const h = handleOf(p);
    if (!h) return createReadStream(p, o);
    const opts = typeof o === 'object' && o ? o : {};
    let at = opts.start ?? 0;
    const end = Math.min(opts.end ?? Infinity, h.src.getSize() - 1);
    const piece = opts.highWaterMark ?? 1 << 18;
    return new Readable({
      read() {
        if (at > end) return void this.push(null);
        used(follow(norm(p)!));
        const b = Buffer.alloc(Math.min(piece, end - at + 1));
        const n = h.src.read(b, { at });
        at += n;
        this.push(n > 0 ? b.subarray(0, n) : null);
      },
    });
  };
  const readFileP = fs.promises.readFile.bind(fs.promises);
  fs.promises.readFile = async (p: unknown, o?: unknown) => (handleOf(p) ? fs.readFileSync(p, o) : readFileP(p, o));
  for (const name of ['writeFileSync', 'appendFileSync', 'truncateSync']) {
    const f = orig(name);
    fs[name] = (p: unknown, ...rest: unknown[]) => {
      forget(p);
      return f(p, ...rest);
    };
  }
  for (const name of ['rmSync', 'unlinkSync', 'rmdirSync']) {
    const f = orig(name);
    fs[name] = (p: unknown, ...rest: unknown[]) => {
      const r = f(p, ...rest);
      forget(p);
      return r;
    };
  }
}
