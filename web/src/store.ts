// The project in the tab (DP9). The operations read and write files synchronously (node:fs, fs.ts), so the project
// lives in memory while the tab is open and is mirrored to the origin private file system (OPFS), where it survives a
// reload and where the service worker (sw.ts) serves media/ to the stage. First visit: an empty project; the sample is
// opened from the Marketplace like any project there (its components' builds come with the page: web/vite.config.ts).
import { Buffer } from 'buffer';
import fs, { touched, vol, written } from './node/fs.ts';
import { backCold, backed, backWith, forget, type ByteSource, type ColdSource } from './node/handles.ts';
import { budgetSoon } from './budget.ts';
import { REPO } from '../../ops/project.ts';
import { language } from './words.ts';
import { addPrebuilt } from '../../ops/components.ts';
import { log } from '../../core/log.ts';
import { exclusiveDir } from '../../ops/history.ts';
import { agreed, alone, hear, merge, merges, ownOnly, remember, tell } from './tabs.ts';
import { Local } from './local-copy.ts';
import { removedFolders, SENTINEL, Sentinel, standIns, startAlone, writtenIn, type Seen, type Why } from './storage-loss.ts';
import { liveEvict } from '../../ops/live-sync.ts';
import { closeProject, idOf } from '../../ops/projects.ts';
import { dirFor, removeOpfs, walk } from './opfs-dir.ts';

/** What the tab keeps: the project and the MOGA home (MOGA_HOME: projects, provider settings, the library index). */
export const ROOT = '/moga';
export const PROJECT = `${ROOT}/project`;
export const HOME = `${ROOT}/home`;
const OPFS_DIR = 'moga';
/** The end of a file's name while the worker writes it beside the file it replaces (opfs-writer.ts). */
const TMP = '.moga-tmp';
/** What of the tab's projects is only in the tab (local-copy.ts): told of each write storage takes or refuses. */
export const local = new Local();
// a write in the tab's folder waits for the mirror until it is stored
written.add((p) => p.startsWith(ROOT + '/') && local.writing(true));
const waiting = () => [...touched].some((p) => p.startsWith(ROOT + '/'));
/** The generation of the mirror's own file this tab knows (storage-loss.ts): read or written at the start, or by the
 * first mirror with room. */
const sentinel = new Sentinel();
/** Look for an emptied storage at the next mirror even with nothing to write: the tab came back to the foreground, or
 * another tab wrote a new generation. */
let look = false;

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
    if (local.memory || (!canCreateWritable && writerBroken)) throw new Error('this browser cannot write to OPFS');
    const root = await opfs();
    await writeOpfs(root, abs.slice(ROOT.length + 1), data);
    if (!canCreateWritable && writerBroken) throw new Error('this browser cannot write to OPFS');
    remember(abs, data);
  });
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

/** Loads the repo files and the project into memory: from OPFS when this browser has one, else an empty project.
 * `kept`: the page's mark of the projects storage held at the last visit (leave-guard.ts), to say what went since. */
export async function boot(kept?: string | null): Promise<{ fresh: boolean }> {
  // a chunk of its own (about 200 KB, cached with the page's other hashed files)
  addPrebuilt((await import('virtual:moga-prebuilt')).default);
  for (const [k, text] of Object.entries(repoText)) put(`${REPO.replace(/\/$/, '')}/${k.replace(/^(\.\.\/)+/, '')}`, text);
  // no room for the tab's folder (a first start with storage full), or no OPFS at all: the tab starts in memory and
  // says nothing is stored, rather than not starting (formal/opfs/StorageLoss.tla, StartInMemory). It writes nothing to
  // storage this visit, so it never puts a fresh project over one it could not read.
  const root = await local.open(() => navigator.storage.getDirectory(), OPFS_DIR);
  if (!root) {
    log('warn', 'web.storage.memory', { data: { why: local.memory } });
    await seed(null);
    touched.clear();
    local.writing(false);
    return { fresh: true };
  }
  // read, and the generation written, alone among the origin's tabs, as each mirror is (storage-loss.ts startAlone)
  // a start: generation only on storage the start read empty (a fresh start), else first: (storage-loss.ts)
  const { any } = await startAlone(
    alone,
    sentinel,
    () => readStart(root, kept),
    ({ empty }) => keepSentinel(root, empty ? 'start' : 'first'),
  );
  local.writing(false);
  // the start is done once moga.ts start has made its own writes (local.started)
  return { fresh: !any };
}

/** Reads the tab's folder at the start: the generation, each project's moga.json, the MOGA home; whether storage holds
 * the start project (any), and whether it held no file at all (empty). */
async function readStart(root: FileSystemDirectoryHandle, kept: string | null | undefined) {
  let any = false;
  let empty = true;
  // the start project's moga.json, read now: a folder with files but without it (its write never finished, or it went
  // while the project's other files stayed) is still the start project, given a moga.json again, never a start that
  // fails on every load
  let meta = false;
  unloaded.clear();
  for await (const [rel, file, handle] of walk(root)) {
    if (rel !== SENTINEL) empty = false;
    // a project's files wait in OPFS until it is opened (ensureProject); only its moga.json is read now, which is all
    // the start screen's list needs (its name, the package it came from)
    // a write the tab never finished is dropped now, a project's too: its folder may not be opened for a long time
    if (rel.endsWith(TMP)) {
      await removeOpfs(root, rel);
      continue;
    }
    if (rel === SENTINEL) {
      sentinel.gen = (await file.text()) || null;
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
  // storage holds no project while the last visit's mark says it held some: the browser cleared it since (its storage
  // reclaimed, site data removed). Said once in the Studio, with the ones the cloud still has (moga.ts marks)
  const lost = local.lostAtStart(kept, any || unloaded.size > 0);
  if (lost.length) log('warn', 'web.storage.cleared', { data: { projects: lost.length, cloud: lost.filter((p) => p.room).length } });
  if (!meta) {
    if (any) log('warn', 'web.project.no-meta', { data: { dir: 'project' } });
    await seed(root);
  }
  return { any, empty };
}

/** Makes sure the mirror's own file holds a generation this tab knows; a new one is told to the other tabs, which
 * look at storage at once. With no room, the next mirror tries again. */
async function keepSentinel(root: FileSystemDirectoryHandle, why: Why) {
  try {
    const wrote = await sentinel.keep(root, why, (data) => writeOpfs(root, SENTINEL, data));
    if (writerBroken) sentinel.lost(why);
    else if (wrote) tell([`${ROOT}/${SENTINEL}`]);
  } catch {
    // keep let go of the generation (storage-loss.ts lost)
  }
}
/** What this tab knows storage holds, for a look at storage before the mirror's own file was ever written: the start
 * project's moga.json, once read from storage or written there. */
const known = () => (agreed(`${PROJECT}/moga.json`) !== undefined ? [`${PROJECT.slice(ROOT.length + 1)}/moga.json`] : []);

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

const isProjectFolder = (abs: string) => abs.startsWith(ROOT + '/') && projectFolder(`${abs.slice(ROOT.length + 1)}/-`) === abs.slice(ROOT.length + 1);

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
 * screen opens it from the Marketplace (@moga/sample, @moga/sample-en) as any project there. With no storage (null),
 * in memory only. */
async function seed(root: FileSystemDirectoryHandle | null) {
  const name = language().startsWith('zh') ? '我的工程' : 'My project';
  put(`${PROJECT}/moga.json`, JSON.stringify({ name }, null, 2) + '\n');
  if (!root) return;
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
  // and whether the browser emptied storage while the tab was away (StorageLoss.tla, Resume)
  look = true;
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
  return alone(mirror).finally(() => local.writing(waiting()));
}
async function mirror(): Promise<void> {
  // a tab that started in memory stores nothing this visit (boot)
  if (local.memory) return void touched.clear();
  // what is gone first, a folder before what was in it (it goes whole), then what is written: in the order they were
  // touched, a project's moga.json could go before its folder, and a tab ended between the two left a folder with
  // files but no moga.json (formal/opfs/OpfsMirror.tla, DirFirst)
  const gone = (p: string) => !fs.existsSync(p);
  const order = (ps: string[]) => ps.sort((a, b) => (gone(a) === gone(b) ? (gone(a) ? a.length - b.length : 0) : gone(a) ? -1 : 1));
  let paths = order([...touched].filter((p) => p.startsWith(ROOT + '/')));
  for (const p of paths) touched.delete(p);
  // an idle tab still looks every few seconds (storage-loss.ts LOOK_EVERY)
  if (!paths.length && !look && !sentinel.idle()) return;
  look = false;
  let root: FileSystemDirectoryHandle;
  try {
    root = await opfs();
  } catch (err) {
    for (const p of paths) failed(p, err);
    return;
  }
  // the browser emptied storage under the open tab (or another tab found it so and wrote its memory back): the whole of
  // memory is written again, not only what changed (StorageLoss.tla, StorageTabs.tla); then the mirror's own file, so
  // the next mirror does not take it for emptied again
  const seen = await sentinel.look(root, known());
  if (seen !== 'kept') paths = order([...new Set([...paths, ...(await emptiedUnder(root, seen))])]);
  if (!paths.length && !sentinel.due(seen, false)) return;
  const told: string[] = [];
  const mergedHere = new Map<string, Take>();
  for (const p of paths) {
    parked.delete(p);
    if (hubSession(p)) {
      try {
        if (await mirrorSession(root, p)) told.push(p);
        failures.delete(p);
        local.stored(p);
      } catch (err) {
        failed(p, err);
      }
      continue;
    }
    const files = !fs.existsSync(p) ? null : fs.statSync(p).isDirectory() ? listFiles(p) : [p];
    if (!files) {
      await removeOpfs(root, p.slice(ROOT.length + 1));
      local.stored(p);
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
        local.stored(f);
        told.push(f);
      } catch (err) {
        failed(f, err);
      }
    }
  }
  const why = sentinel.due(seen, told.length > 0);
  if (why) await keepSentinel(root, why);
  tell(told);
  local.mirrored(told);
  if (mergedHere.size) void intoMemory(mergedHere);
}

/** Storage was emptied under the tab: every file memory holds, to write again (storage-loss.ts). A project whose files
 * were still only in storage (never opened in this tab) went with it, unless another tab wrote it back (its moga.json
 * is there again), and is said as lost; as this tab cannot know whether another tab still has it open and writes it
 * back later, it is said as maybe open elsewhere (maybeOpen), and taken back if one does (hear, local.found). A media
 * file whose bytes this tab read from storage (node/handles.ts) is read again where another tab wrote it back, left in
 * the cloud where its live-synced project's room has its very bytes, and else dropped from memory, so its media state
 * says it is missing (standIns). `seen`: written back by another tab (repaired), this tab's changes since they agreed
 * merge onto that tab's as any other tab's edit; started afresh by another tab or emptied, this tab's files win. */
async function emptiedUnder(root: FileSystemDirectoryHandle, seen: Seen): Promise<string[]> {
  const gone: string[] = [];
  for (const d of unloaded.keys()) if (seen === 'emptied' || (await readOpfs(root, `${d.slice(ROOT.length + 1)}/moga.json`)) === null) gone.push(d);
  local.lose(gone.map((d) => ({ ...(local.describe?.(d) ?? { name: d.slice(d.lastIndexOf('/') + 1) }), maybeOpen: true, dir: d })));
  // not written again as a folder with only its moga.json, which would open as an empty project: gone here too, and
  // quietly (not a removal to mirror or tell: another tab may be writing it back)
  // (the start project keeps its moga.json in memory: the tab works in it, now empty)
  for (const d of gone) {
    unloaded.delete(d);
    if (d !== PROJECT) {
      forget(d);
      vol.rmSync(d, { recursive: true, force: true });
      // and nothing of it agreed, so another tab's writing it back is taken in (hear)
      remember(`${d}/moga.json`, null);
    }
  }
  const media = await standIns(
    backed().filter((f) => !BAKED.test(f)),
    {
      stored: (f) => backAgain(root, f),
      cloud: (f) => {
        const folder = projectFolder(f.slice(ROOT.length + 1));
        return folder ? liveEvict(`${ROOT}/${folder}`, f.slice(ROOT.length + folder.length + 2)) : Promise.resolve(false);
      },
      drop: (f) => {
        forget(f);
        vol.rmSync(f, { force: true });
      },
    },
  );
  // a baked second is a cache, made again when the preview needs it: its stand-in goes
  for (const f of backed().filter((f) => BAKED.test(f))) {
    forget(f);
    vol.rmSync(f, { force: true });
  }
  log('warn', 'web.storage.emptied', { data: { seen, unopened: gone.length, media: media.gone.length, cloud: media.cloud.length } });
  const inStorage = new Set(backed());
  const again = listFiles(ROOT).filter((f) => !inStorage.has(f) && !BAKED.test(f));
  // emptied, storage agrees on nothing now: a file absent there is not another tab's removal (a sign-out, tabs.ts),
  // only lost; written back by another tab, what this tab agreed with it before stays the base its changes merge from
  if (seen !== 'repaired') for (const f of again) remember(f, null);
  return again;
}

/** A media file another tab wrote back to storage: read through a handle on the stored file from now on (the old
 * handle let go: its file went with the storage). False when storage does not have it. */
async function backAgain(root: FileSystemDirectoryHandle, abs: string): Promise<boolean> {
  const { dir, name } = await dirFor(root, abs.slice(ROOT.length + 1), false);
  const h = await dir.getFileHandle(name);
  const size = (await h.getFile()).size;
  const src = size ? await readHandle(h) : null;
  if (!src) return false;
  if (src.getSize() !== size) return (src.close(), false);
  backWith(vol, abs, src);
  return true;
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
  // a tab in memory has no storage to read another tab's writes from
  if (local.memory) return;
  // another tab wrote a new generation of the mirror's own file (storage-loss.ts): this tab looks at storage now, and
  // the page asks before the tab closes until it has
  if (paths.includes(`${ROOT}/${SENTINEL}`)) {
    look = true;
    // read even by a tab whose own generation was never written (storage full at its start)
    sentinel.told();
    local.writing(true);
    void flush();
  }
  void alone(async () => {
    const root = await opfs();
    const want = new Map<string, Take>();
    // a project another tab deleted, which this tab holds: let go here too (closed, so nothing serves or syncs it, and
    // quietly: storage has it removed already), or this tab would list it again and write it back
    const removed = await removedFolders(paths, {
      holds: (abs) => abs !== PROJECT && isProjectFolder(abs) && (unloaded.has(abs) || fs.existsSync(`${abs}/moga.json`)),
      stored: async (abs) => (await readOpfs(root, `${abs.slice(ROOT.length + 1)}/moga.json`)) !== null,
      // written here and not stored yet: to mirror, failed and tried again, parked, or refused (and said)
      changed: (abs) => writtenIn(abs, touched, failures.keys(), parked) || local.refusedIn(abs),
    });
    for (const d of removed) {
      closeProject(idOf(d), d);
      // nothing of it is only here now: the page no longer asks for it
      local.stored(d);
      unloaded.delete(d);
      forget(d);
      vol.rmSync(d, { recursive: true, force: true });
    }
    if (removed.length) local.mirrored(removed);
    for (const abs of paths) {
      if (!abs.startsWith(ROOT + '/') || ownOnly(abs) || abs === `${ROOT}/${SENTINEL}` || removed.includes(abs)) continue;
      const rel = abs.slice(ROOT.length + 1);
      const folder = projectFolder(rel);
      // a project said as lost when storage was emptied, written back by another tab that had it open
      if (folder && rel === `${folder}/moga.json`) local.found(`${ROOT}/${folder}`);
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
  // only in this tab now (the Studio's 未保存到本机): at once for a full storage; another error once it is parked, as a
  // handle another tab held for a moment is not worth saying
  if ((err as Error)?.name === 'QuotaExceededError' || n >= TRIES) local.refuse(p, err);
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
