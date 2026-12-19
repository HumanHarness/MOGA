// The project in the tab (DP9). The operations read and write files synchronously (node:fs, fs.ts), so the project
// lives in memory while the tab is open and is mirrored to the origin private file system (OPFS), where it survives a
// reload and where the service worker (sw.ts) serves media/ to the stage. First visit: an empty project; the sample is
// opened from the Marketplace like any project there (its components' builds come with the page: web/vite.config.ts).
import { Buffer } from 'buffer';
import fs, { touched, vol } from './node/fs.ts';
import { backCold, backed, backWith, type ByteSource, type ColdSource } from './node/handles.ts';
import { budgetSoon } from './budget.ts';
import { REPO } from '../../ops/project.ts';
import { language } from './words.ts';
import { addPrebuilt } from '../../ops/components.ts';
import { log } from '../../core/log.ts';
import { exclusiveDir } from '../../ops/history.ts';
import { agreed, alone, hear, merge, merges, ownOnly, remember, tell } from './tabs.ts';

/** What the tab keeps: the project and the MOGA home (MOGA_HOME: projects, provider settings, the library index). */
export const ROOT = '/moga';
export const PROJECT = `${ROOT}/project`;
export const HOME = `${ROOT}/home`;
const OPFS_DIR = 'moga';
/** The end of a file's name while the worker writes it beside the file it replaces (opfs-writer.ts). */
const TMP = '.moga-tmp';

// What the operations read from the MOGA repo: the M3 Expressive and video tokens, the style packages,
// the agent's skills, put where ops/project.ts looks for them (REPO, from the module's own URL).
const repoText = import.meta.glob(['../../tokens/**/*.json', '../../styles/**/*', '../../skills/**/*.md'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

// MOGA's engine library (its packs' components, read and packed by convert_project), each file fetched the first time
// a project in JSON is converted in the tab, not with the page
const libraryFiles = import.meta.glob('../../engine/library/**/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;
let library: Promise<void> | undefined;
/** MOGA's engine library in the tab's files, where ops/project.ts REPO says it is; loaded once. */
export function loadLibrary(): Promise<void> {
  return (library ??= Promise.all(
    Object.entries(libraryFiles).map(async ([k, url]) => {
      const bytes = new Uint8Array(await (await fetch(await url())).arrayBuffer());
      put(`${REPO.replace(/\/$/, '')}/${k.replace(/^(\.\.\/)+/, '')}`, bytes);
    }),
  ).then(
    () => undefined,
    // a fetch that failed is tried again the next time
    (e: unknown) => {
      library = undefined;
      throw e;
    },
  ));
}

async function opfs(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR, { create: true });
}
async function dirFor(root: FileSystemDirectoryHandle, rel: string, create: boolean) {
  let d = root;
  const parts = rel.split('/');
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
  return { dir: d, name: parts.at(-1)! };
}
// How this browser writes to OPFS. createWritable where it exists (Chromium, Firefox, Safari 26+); Safari before 26
// (iOS 18 and earlier) has getFileHandle but no createWritable, so the write goes to a worker with a sync access handle
// (opfs-writer.ts). If neither works the project stays in memory for this visit: the tab still starts.
const canCreateWritable = typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;
let writer: Worker | null = null;
let writerBroken = false;
let nextWrite = 0;
const pendingWrites = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
function opfsWriter(): Worker {
  if (writer) return writer;
  const w = new Worker(new URL('./opfs-writer.ts', import.meta.url), {
    type: 'module',
  });
  w.onmessage = (e: MessageEvent<import('./opfs-writer.ts').WriteReply>) => {
    const p = pendingWrites.get(e.data.id);
    pendingWrites.delete(e.data.id);
    if (e.data.quota) p?.reject(new DOMException(e.data.error, 'QuotaExceededError'));
    else if (e.data.error) p?.reject(new Error(e.data.error));
    else p?.resolve();
  };
  w.onerror = (e) => {
    for (const p of pendingWrites.values()) p.reject(new Error(e.message || 'OPFS writer failed'));
    pendingWrites.clear();
  };
  return (writer = w);
}
function writeInWorker(path: string, data: Uint8Array): Promise<void> {
  const id = ++nextWrite;
  return new Promise((resolve, reject) => {
    pendingWrites.set(id, { resolve, reject });
    opfsWriter().postMessage({ id, path, data });
  });
}
// Every file is replaced whole or not at all, so a tab ended mid-write (jetsam on an iPad, a crash, a reload) leaves the
// old file, never a cut one. createWritable writes to a swap file the browser puts in place on close (the standard);
// the worker writes beside the file and moves it in (opfs-writer.ts).
async function writeOpfs(root: FileSystemDirectoryHandle, rel: string, data: Uint8Array) {
  if (canCreateWritable) {
    const { dir, name } = await dirFor(root, rel, true);
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    try {
      await w.write(data as unknown as ArrayBuffer);
    } catch (err) {
      // the swap file is dropped and the file stays as it was
      await w.abort().catch(() => {});
      throw err;
    }
    await w.close();
    return;
  }
  if (writerBroken) return;
  try {
    await writeInWorker(`${OPFS_DIR}/${rel}`, data);
  } catch (err) {
    // A full disk is temporary and affects only this write, not the worker.
    if ((err as Error)?.name === 'QuotaExceededError') throw err;
    writerBroken = true;
    console.warn('[moga] this browser cannot write to OPFS; the project is kept in memory for this visit', err);
  }
}
/** Writes a small file and resolves once it is in browser storage to stay, not at the next mirror: what live sync keeps
 * of who this copy is before a change goes out (ops/live-sync.ts host.keep, the phone app's engine). Rejects when the
 * browser cannot write to OPFS, so live sync stops keeping it instead of trusting a record that was never written. */
export async function keepThrough(abs: string, text: string): Promise<void> {
  const data = new TextEncoder().encode(text);
  fs.writeFileSync(abs, data);
  await alone(async () => {
    if (!canCreateWritable && writerBroken) throw new Error('this browser cannot write to OPFS');
    const root = await opfs();
    await writeOpfs(root, abs.slice(ROOT.length + 1), data);
    if (!canCreateWritable && writerBroken) throw new Error('this browser cannot write to OPFS');
    remember(abs, data);
  });
}
async function removeOpfs(root: FileSystemDirectoryHandle, rel: string) {
  try {
    const { dir, name } = await dirFor(root, rel, false);
    await dir.removeEntry(name, { recursive: true });
  } catch {}
}
async function* walk(d: FileSystemDirectoryHandle, prefix = ''): AsyncGenerator<[string, File, FileSystemFileHandle]> {
  for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (h.kind === 'directory') yield* walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
    else yield [`${prefix}${name}`, await (h as FileSystemFileHandle).getFile(), h as FileSystemFileHandle];
  }
}

/** A media file this size or larger stays in browser storage and is read through its handle (node/handles.ts), where
 * the engine runs in a worker: the only place a handle reads synchronously, as the operations read. */
const IN_STORAGE = 1 << 20;
// .f32: a sound's samples as the stage plays them (ops/sound-conform.ts) and with its noise taken out (ops/denoise.ts)
const MEDIA = /\.(mp4|mov|m4v|webm|mkv|mxf|mp3|wav|m4a|aac|ogg|oga|flac|png|jpe?g|webp|gif|avif|f32)$/i;
const canBack = () =>
  typeof document === 'undefined' && typeof FileSystemFileHandle !== 'undefined' && 'createSyncAccessHandle' in FileSystemFileHandle.prototype;
/** Opens a stored file's handle for reading, shared with other tabs where the browser can (mode read-only, Chrome 121+). */
async function readHandle(h: FileSystemFileHandle): Promise<ByteSource | null> {
  try {
    return (await (h as unknown as { createSyncAccessHandle(o: object): Promise<ByteSource> }).createSyncAccessHandle({ mode: 'read-only' })) ?? null;
  } catch {
    return null; // another tab holds it, or this browser cannot: its bytes are read into memory
  }
}
/** A frame the engine preview baked, or a page's frame kept (ops/engine-baked.ts): only ever read whole, asynchronously, as the preview plays
 * it (serve-baked.ts), so it stays in storage whatever its size, with no handle held open. */
const BAKED = /\/out\/baked\/(engine|pages)\/[0-9a-f]{32}\.rgba\.z$/;
const coldReader =
  (h: FileSystemFileHandle): ColdSource =>
  async (lo, hi) =>
    new Uint8Array(await (await h.getFile()).slice(lo, hi + 1).arrayBuffer());
/** Leaves a baked second's bytes in storage: in memory, an empty stand-in with its size and time. */
function keepCold(abs: string, size: number, lastModified: number, h: FileSystemFileHandle) {
  vol.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
  vol.writeFileSync(abs, '');
  const t = new Date(lastModified);
  vol.utimesSync(abs, t, t);
  backCold(vol, abs, size, coldReader(h));
}

/** Leaves a media file's bytes in storage: in memory it is an empty stand-in with the stored file's time. */
async function keepInStorage(abs: string, file: { size: number; lastModified: number }, h: FileSystemFileHandle): Promise<boolean> {
  if (!canBack() || file.size < IN_STORAGE || !MEDIA.test(abs)) return false;
  const src = await readHandle(h);
  if (!src) return false;
  if (src.getSize() !== file.size) {
    src.close();
    return false;
  }
  vol.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
  vol.writeFileSync(abs, '');
  const t = new Date(file.lastModified);
  vol.utimesSync(abs, t, t);
  backWith(vol, abs, src);
  return true;
}

/** Writes at byte offsets of a file being made. */
export type Put = (bytes: Uint8Array, at: number) => void;
type SyncHandle = ByteSource & { write(b: Uint8Array, at: { at: number }): number; truncate(n: number): void; flush(): void };

/**
 * Makes the file `abs` a piece at a time straight in browser storage, never whole in memory (an hour of a sound's
 * samples is 1.4 GB): `make` writes at offsets as it works the bytes out. Written beside the file and moved in once
 * whole, so a tab ended mid-way leaves no cut file; then the file in memory is an empty stand-in read through its
 * handle, as a stored media file's. Where there are no sync handles (the page, or a browser without them) the pieces
 * are put together in memory and mirrored, as any file written.
 */
export async function writeInStorage(abs: string, make: (put: Put) => Promise<void>): Promise<void> {
  const parts: [Uint8Array, number][] = [];
  const inMemory = async () => {
    await make((b, at) => parts.push([b.slice(), at]));
    const all = new Uint8Array(parts.reduce((n, [b, at]) => Math.max(n, at + b.length), 0));
    for (const [b, at] of parts) all.set(b, at);
    put(abs, all);
  };
  if (!canBack()) return inMemory();
  const root = await opfs();
  const { dir, name } = await dirFor(root, abs.slice(ROOT.length + 1), true);
  // beside it under a name still read through a handle, should a tab end mid-way (pcm.part.f32), where the browser can
  // move a stored file; else in place
  const canMove = 'move' in FileSystemFileHandle.prototype;
  const part = canMove ? name.replace(/(\.[^.]*)?$/, '.part$1') : name;
  const file = await dir.getFileHandle(part, { create: true });
  const h = (await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle()) as SyncHandle;
  try {
    h.truncate(0);
    await make((b, at) => {
      for (let done = 0; done < b.length;) done += h.write(b.subarray(done), { at: at + done });
    });
    h.flush();
  } catch (e) {
    h.close();
    await dir.removeEntry(part).catch(() => {});
    throw e;
  }
  h.close();
  if (canMove) await (file as unknown as { move(name: string): Promise<void> }).move(name);
  const stored = await (await dir.getFileHandle(name)).getFile();
  if (!(await keepInStorage(abs, stored, await dir.getFileHandle(name)))) {
    // too small to leave in storage, or no handle to read it through: in memory, and already stored
    const data = new Uint8Array(await stored.arrayBuffer());
    vol.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
    vol.writeFileSync(abs, data);
    remember(abs, data);
  }
}

function put(abs: string, data: string | Uint8Array) {
  fs.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
  fs.writeFileSync(abs, typeof data === 'string' ? data : Buffer.from(data));
}

/** Loads the repo files and the project into memory: from OPFS when this browser has one, else the sample. */
export async function boot(): Promise<{ fresh: boolean }> {
  // a chunk of its own (about 200 KB, cached with the page's other hashed files)
  addPrebuilt((await import('virtual:moga-prebuilt')).default);
  for (const [k, text] of Object.entries(repoText)) put(`${REPO.replace(/\/$/, '')}/${k.replace(/^(\.\.\/)+/, '')}`, text);
  const root = await opfs();
  let any = false;
  // the start project's moga.json, read now: a folder with files but without it (its write never finished, or it went
  // while the project's other files stayed) is still the start project, given a moga.json again, never a start that
  // fails on every load
  let meta = false;
  unloaded.clear();
  for await (const [rel, file, handle] of walk(root)) {
    // a project's files wait in OPFS until it is opened (ensureProject); only its moga.json is read now, which is all
    // the start screen's list needs (its name, the package it came from)
    // a write the tab never finished is dropped now, a project's too: its folder may not be opened for a long time
    if (rel.endsWith(TMP)) {
      await removeOpfs(root, rel);
      continue;
    }
    const folder = projectFolder(rel);
    if (folder && rel !== `${folder}/moga.json`) {
      if (rel.startsWith('project/')) any = true;
      unloaded.set(`${ROOT}/${folder}`, null);
      continue;
    }
    if (await take(root, rel, file, handle)) {
      if (rel.startsWith('project/')) any = true;
      if (rel === 'project/moga.json') meta = true;
    }
  }
  touched.clear();
  if (!meta) {
    if (any) log('warn', 'web.project.no-meta', { data: { dir: 'project' } });
    await seed(root);
  }
  return { fresh: !any };
}

/** Puts one OPFS file into memory; false when it is a write that never finished. */
async function take(root: FileSystemDirectoryHandle, rel: string, file: File, handle?: FileSystemFileHandle): Promise<boolean> {
  // a write the tab never finished: the file beside the one it was to replace (opfs-writer.ts), which stays as it was
  if (rel.endsWith(TMP)) {
    await removeOpfs(root, rel);
    return false;
  }
  // an older MOGA (and a browser that cannot move a file) made a file empty before writing its bytes, so a reload in
  // between leaves an empty one: no JSON file is empty, so one is a write that never finished, and is treated as never
  // written
  if (!file.size && rel.endsWith('.json')) return false;
  if (handle && BAKED.test(`${ROOT}/${rel}`)) {
    keepCold(`${ROOT}/${rel}`, file.size, file.lastModified, handle);
    return true;
  }
  if (handle && (await keepInStorage(`${ROOT}/${rel}`, file, handle))) return true;
  const data = new Uint8Array(await file.arrayBuffer());
  put(`${ROOT}/${rel}`, data);
  remember(`${ROOT}/${rel}`, data);
  return true;
}

/** The project folder a stored file belongs to (`project`, or `home/.moga/projects/<name>`, where new_project and the
 * Marketplace's copies go), or null for the MOGA home's own files. */
function projectFolder(rel: string): string | null {
  const m = /^(project|home\/(?:\.moga\/)?projects\/[^/]+)\/./.exec(rel);
  return m ? m[1]! : null;
}

/** Project folders whose files are still only in OPFS, each with its load once one has started. Opening the app reads
 * no project: every project ever opened in this browser, media included, used to be read into memory before the start
 * screen showed (an iPad ran out of memory; a computer slowed down). A project is read when something first asks for it:
 * a request to it, or an operation on it or naming it (moga.ts). */
const unloaded = new Map<string, Promise<void> | null>();

/** Reads a project's files from OPFS into memory, once; at once when it is already there (or is no stored project). A
 * file written in memory meanwhile is newer than the stored one and stays. */
export function ensureProject(dir: string): Promise<void> {
  const d = dir.replace(/\/+$/, '');
  if (!unloaded.has(d)) return Promise.resolve();
  let p = unloaded.get(d);
  if (!p) {
    p = loadFolder(d).then(
      () => void unloaded.delete(d),
      (err) => {
        // tried again by the next ask
        unloaded.set(d, null);
        throw err;
      },
    );
    unloaded.set(d, p);
  }
  return p;
}
/** Every project folder not read yet, by its path in memory. */
export const unloadedProjects = () => [...unloaded.keys()];

async function loadFolder(abs: string) {
  const root = await opfs();
  const rel = abs.slice(ROOT.length + 1);
  let dir: FileSystemDirectoryHandle;
  try {
    dir = (await dirFor(root, `${rel}/-`, false)).dir;
  } catch {
    return; // removed meanwhile
  }
  const t0 = performance.now();
  for await (const [inner, file, handle] of walk(dir, `${rel}/`)) {
    if (fs.existsSync(`${ROOT}/${inner}`)) continue;
    await take(root, inner, file, handle);
  }
  log('info', 'web.project.read', { ms: Math.round(performance.now() - t0), data: { dir: rel } });
}

/** A first visit's project: an empty one, named in the language Studio shows. The sample is not copied in: the start
 * screen opens it from the Marketplace (@moga/sample, @moga/sample-en) as any project there. */
async function seed(root: FileSystemDirectoryHandle) {
  const name = language().startsWith('zh') ? '我的工程' : 'My project';
  put(`${PROJECT}/moga.json`, JSON.stringify({ name }, null, 2) + '\n');
  for (const f of listFiles(PROJECT)) {
    const data = fs.readFileSync(f) as Uint8Array;
    try {
      await writeOpfs(root, f.slice(ROOT.length + 1), data);
      remember(f, data);
      touched.delete(f);
    } catch (err) {
      if ((err as Error)?.name !== 'QuotaExceededError') throw err;
      failed(f, err);
    }
  }
}

function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return (fs.readdirSync(dir) as string[]).flatMap((n) => {
    const p = `${dir}/${n}`;
    return fs.statSync(p).isDirectory() ? listFiles(p) : [p];
  });
}

/** Mirrors what the last operations wrote or removed to OPFS. One mirror runs at a time: the next waits for it and
 * then takes everything written meanwhile, so an older body never lands after a newer one. A file whose write failed
 * (storage full) is tried again by the next mirrors, alone (never the whole folder it was written with), and put aside after
 * `TRIES` failures until the tab resumes or the file changes: the mirror runs every second (moga.ts), so a file that never fits must not be
 * written again every second for as long as the tab is open (the lag and the iPad's memory running out after #513).
 * Never rejects. */
export function flush(): Promise<void> {
  if (nextFlush) return nextFlush;
  if (!flushing) return (flushing = flushOnce().finally(() => (flushing = null)));
  return (nextFlush = flushing.then(() => {
    nextFlush = null;
    return flush();
  }));
}
let flushing: Promise<void> | null = null;
let nextFlush: Promise<void> | null = null;
/** How many mirrors in a row may fail to write one file before it is left as it is in OPFS. */
export const TRIES = 3;
/** Each file whose last write failed, with the failures in a row. */
const failures = new Map<string, number>();
const parked = new Set<string>();

/** A return to the foreground gives failed writes a fresh, bounded retry budget. Read
 * the current contents, so a new edit or deletion while full wins over the old one. */
export function resumeMirror() {
  if (!parked.size) return;
  for (const p of parked) touched.add(p);
  parked.clear();
  void flush();
}

export const hubSession = (abs: string) => abs === HOME + '/hub.json' || abs === HOME + '/.moga/hub.json';

function sessionKey(text: string | undefined | null) {
  if (!text) return null;
  try {
    const { hub, token, user } = JSON.parse(text);
    return JSON.stringify([hub, token, user?.id]);
  } catch {
    return null;
  }
}

/** hub.json is one sign-in, never a collection of independently mergeable fields.
 * A delayed refresh or sign-out belongs only to the session it started with. */
async function mirrorSession(root: FileSystemDirectoryHandle, abs: string) {
  const rel = abs.slice(ROOT.length + 1);
  const mine = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  const before = sessionKey(agreed(abs));
  const current = await readOpfs(root, rel, true);
  if (sessionKey(current) !== before && (!mine || sessionKey(mine) === before)) {
    await intoMemory(new Map([[abs, { expect: mine, data: current }]]));
    return false;
  }
  const data = mine === null ? null : new TextEncoder().encode(mine);
  if (data === null) await removeOpfs(root, rel);
  else await writeOpfs(root, rel, data);
  remember(abs, data);
  return true;
}

function flushOnce(): Promise<void> {
  // one tab's mirror at a time, so another tab's never lands in the middle of this one's (tabs.ts)
  return alone(mirror);
}
async function mirror(): Promise<void> {
  // what is gone first, a folder before what was in it (it goes whole), then what is written: in the order they were
  // touched, a project's moga.json could go before its folder, and a tab ended between the two left a folder with
  // files but no moga.json (formal/opfs/OpfsMirror.tla, DirFirst)
  const gone = (p: string) => !fs.existsSync(p);
  const paths = [...touched]
    .filter((p) => p.startsWith(ROOT + '/'))
    .sort((a, b) => (gone(a) === gone(b) ? (gone(a) ? a.length - b.length : 0) : gone(a) ? -1 : 1));
  for (const p of paths) touched.delete(p);
  if (!paths.length) return;
  let root: FileSystemDirectoryHandle;
  try {
    root = await opfs();
  } catch (err) {
    for (const p of paths) failed(p, err);
    return;
  }
  const told: string[] = [];
  const mergedHere = new Map<string, Take>();
  for (const p of paths) {
    parked.delete(p);
    if (hubSession(p)) {
      try {
        if (await mirrorSession(root, p)) told.push(p);
        failures.delete(p);
      } catch (err) {
        failed(p, err);
      }
      continue;
    }
    const files = !fs.existsSync(p) ? null : fs.statSync(p).isDirectory() ? listFiles(p) : [p];
    if (!files) {
      await removeOpfs(root, p.slice(ROOT.length + 1));
      remember(p, null);
      failures.delete(p);
      told.push(p);
      continue;
    }
    for (const f of files) {
      try {
        let data = fs.readFileSync(f) as Uint8Array;
        // another tab wrote this file since this one last read it: this tab's changes go on top of that tab's
        if (merges(f, data.length) && !ownOnly(f)) {
          const rel = f.slice(ROOT.length + 1);
          const theirs = await readOpfs(root, rel);
          const was = agreed(f);
          if (theirs !== null && theirs !== was) {
            const folder = projectFolder(rel);
            const file = folder ? rel.slice(folder.length + 1) : f;
            const mine = new TextDecoder().decode(data);
            const merged = merge(file, was, mine, theirs);
            if (merged !== mine) {
              mergedHere.set(f, { expect: mine, data: merged });
              data = new TextEncoder().encode(merged);
            }
          }
        }
        await writeOpfs(root, f.slice(ROOT.length + 1), data);
        // a media file now in storage leaves memory, unless it was written again meanwhile
        if (!touched.has(f) && BAKED.test(f)) await coldNow(root, f, data.length);
        else if (!touched.has(f) && data.length >= IN_STORAGE && MEDIA.test(f) && canBack()) {
          await storedNow(root, f, data.length);
          // storage grew: past its budget, the media read least lately go back to the cloud (budget.ts)
          budgetSoon();
        }
        // a merged file is agreed as this tab had it, until the merge is in memory too (below): a write made here
        // meanwhile then still merges onto storage's
        remember(f, mergedHere.has(f) ? new TextEncoder().encode(mergedHere.get(f)!.expect!) : data);
        parked.delete(f);
        failures.delete(f);
        told.push(f);
      } catch (err) {
        failed(f, err);
      }
    }
  }
  tell(told);
  if (mergedHere.size) void intoMemory(mergedHere);
}

// for checks (test/web-opfs-media.test.ts): the files read from storage now
(globalThis as { mogaInStorage?: () => string[] }).mogaInStorage = backed;

/** A baked second the mirror just wrote: read from storage by range from now on, its bytes let go from memory. */
async function coldNow(root: FileSystemDirectoryHandle, abs: string, size: number) {
  try {
    const { dir, name } = await dirFor(root, abs.slice(ROOT.length + 1), false);
    const h = await dir.getFileHandle(name);
    if ((await h.getFile()).size !== size) return;
    // written again meanwhile: memory keeps the newer bytes
    if (touched.has(abs) || !fs.existsSync(abs) || fs.statSync(abs).size !== size) return;
    backCold(vol, abs, size, coldReader(h));
  } catch {
    // stays in memory
  }
}

/** A media file the mirror just wrote: read from storage from now on, its bytes let go from memory. */
async function storedNow(root: FileSystemDirectoryHandle, abs: string, size: number) {
  try {
    const { dir, name } = await dirFor(root, abs.slice(ROOT.length + 1), false);
    const h = await dir.getFileHandle(name);
    if (touched.has(abs) || !fs.existsSync(abs) || fs.statSync(abs).size !== size) return;
    const src = await readHandle(h);
    if (!src) return;
    // written again while the handle opened: memory keeps the newer bytes
    if (touched.has(abs) || src.getSize() !== size) return src.close();
    backWith(vol, abs, src);
  } catch {
    // stays in memory
  }
}

/** A file's text in browser storage, or null when it is not there. */
async function readOpfs(root: FileSystemDirectoryHandle, rel: string, strict = false): Promise<string | null> {
  try {
    const { dir, name } = await dirFor(root, rel, false);
    return await (await (await dir.getFileHandle(name)).getFile()).text();
  } catch (err) {
    if (strict && (err as Error).name !== 'NotFoundError') throw err;
    return null;
  }
}

/** What to put in memory at a path (null: remove it), and only if the file is still this text there (null: not there;
 * undefined: if this tab has not written it since its last mirror). */
type Take = { expect: string | null | undefined; data: string | Uint8Array | null };

/** Writes into memory what another tab put in storage (or a merge with it), under the file's project's lock so no
 * operation sees half of it, and only where the file is still as this tab had it: a write made meanwhile stays, and the
 * next mirror merges it. */
async function intoMemory(want: Map<string, Take>) {
  const byProject = new Map<string, string[]>();
  for (const abs of want.keys()) {
    const folder = projectFolder(abs.slice(ROOT.length + 1));
    const key = folder ? `${ROOT}/${folder}` : '';
    byProject.set(key, [...(byProject.get(key) ?? []), abs]);
  }
  for (const [project, files] of byProject) {
    const run = () => {
      for (const abs of files) {
        const { expect, data } = want.get(abs)!;
        if (expect === undefined ? touched.has(abs) : (fs.existsSync(abs) ? (fs.readFileSync(abs, 'utf8') as string) : null) !== expect) continue;
        if (data === null) fs.rmSync(abs, { recursive: true, force: true });
        else put(abs, data);
        // already in storage: nothing for this tab's own mirror to write back
        touched.delete(abs);
        remember(abs, data === null ? null : typeof data === 'string' ? new TextEncoder().encode(data) : data);
      }
    };
    if (project && fs.existsSync(`${project}/moga.json`)) await exclusiveDir(project, run).catch(() => {});
    else run();
  }
}

// another tab wrote files to storage: taken into memory where this tab has not changed them since it last read them
hear((paths) => {
  void alone(async () => {
    const root = await opfs();
    const want = new Map<string, Take>();
    for (const abs of paths) {
      if (!abs.startsWith(ROOT + '/') || ownOnly(abs)) continue;
      const rel = abs.slice(ROOT.length + 1);
      const folder = projectFolder(rel);
      // a project not read yet reads storage as it is when it is opened
      if (folder && unloaded.has(`${ROOT}/${folder}`)) continue;
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) continue;
      let theirs: Uint8Array | null = null;
      try {
        const { dir, name } = await dirFor(root, rel, false);
        theirs = new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer());
      } catch {}
      const was = agreed(abs);
      if (was === undefined && !merges(abs, theirs?.length ?? 0)) {
        // media: the other tab's, unless this tab wrote it since its last mirror
        want.set(abs, { expect: undefined, data: theirs });
        continue;
      }
      const mine = fs.existsSync(abs) ? (fs.readFileSync(abs, 'utf8') as string) : null;
      // changed here since this tab last agreed with storage: left, and merged by this tab's next mirror
      if (mine !== (was ?? null)) continue;
      want.set(abs, { expect: mine, data: theirs && new TextDecoder().decode(theirs) });
    }
    return want;
  }).then((want) => (want.size ? intoMemory(want) : undefined));
});

function failed(p: string, err: unknown) {
  const n = (failures.get(p) ?? 0) + 1;
  if (n >= TRIES) {
    failures.delete(p);
    parked.add(p);
    console.warn(`[moga] could not save ${p.slice(ROOT.length + 1)} to browser storage; retrying on resume or change`, err);
    return;
  }
  failures.set(p, n);
  touched.add(p);
  if (n === 1) console.warn(`[moga] could not save ${p.slice(ROOT.length + 1)} to browser storage; trying again`, err);
}

/** Starts over from the sample project. */
export async function reset(): Promise<void> {
  const top = await navigator.storage.getDirectory();
  await top.removeEntry(OPFS_DIR, { recursive: true }).catch(() => {});
  vol.reset();
  parked.clear();
  failures.clear();
  unloaded.clear();
}

/** Adds a file the person dropped in (or one read from a repository) to media/. */
export async function addMedia(name: string, bytes: Uint8Array): Promise<string> {
  const safe = name.replace(/[^\w.-]+/g, '-');
  put(`${PROJECT}/media/${safe}`, bytes);
  await flush();
  return `media/${safe}`;
}

export const readProjectFile = (rel: string) => fs.readFileSync(`${PROJECT}/${rel}`) as Uint8Array;
