// Whole projects on MOGA Hub, from this computer (FR1): save a project to the cloud, open it on another computer, pull
// what another computer saved, and open a copy of a project made public before projects were packages (a project goes
// public as a package of kind project now: project-package.ts).
// The Hub's side is hub/projects.ts. A save sends a manifest (each file's path, size, sha256 and its chunks of at most
// CHUNK bytes) after the chunks the Hub lacks, so a video already in the cloud is never sent again; opening downloads
// each chunk through download.ts (progress, resume, retries, sha256) and checks each whole file.
// Each project folder saved or opened from the cloud is bound to its cloud project in the MOGA home
// (cloud/<project id>.json: { hub, dir, project, base, baseFiles, cache }): base is the snapshot the folder last matched,
// so a save that another computer's save overtook is refused unless forced (the other one stays in the history), and a
// pull only updates a folder with no changes of its own since base (otherwise the cloud's is opened as a copy beside
// it). cache keeps each file's hash by size and modification time, so an unchanged video is not read again.
// Left out of every upload: out/ (renders and caches), .git, node_modules, .env files, OS litter and partial
// downloads. An end-to-end encrypted project (moga.json `e2ee`, seal.ts) sends every file but moga.json sealed: its
// chunks are named by their sealed bytes, and opening or pulling opens them with this device's key.
import { halfCopy } from './rel.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { COVER_FILE, home, idOf, onMoved, openProject, viewIn, type ProjectEntry } from './projects.ts';
import { authed, call, hubAnswer, hubStatus, hubUrl, token, type HubUser } from './hub.ts';
import { addLater, comesLater, comingPointer, comingPointers, dropLater, mediaLater, pointer } from './media-later.ts';
import { download, downloadGroup, type Download } from './download.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { openFile, SEAL_OVERHEAD, sealChunk, sealOf, type Seal } from './seal.ts';
import { projectSource, syncKind } from './sync-kinds.ts';
import { recoverIfPending } from './history.ts';
import { branchHash } from '../core/branch-file.ts';
import { checkBranchSnapshot, checkedPath, materializeBranches, publish } from './branch-migrate.ts';
import type { Bytes } from '../core/sync-patch.ts';
import { mogaAgent } from './user-agent.ts';
import { Effect } from 'effect';
import { hubTime, inParallel, Transient, withRetry } from './cloud-parallel.ts';
import { coded } from '../core/error-code.ts';
export { inParallel };

export const CHUNK = 32 * 1024 * 1024;
export const LICENSES = ['CC-BY-4.0', 'CC-BY-NC-4.0', 'CC0-1.0', 'view-only'] as const;
export type License = (typeof LICENSES)[number];

export type ManifestFile = { size: number; sha256: string; chunks: string[] };
export type Manifest = { format: 1; name: string; files: Record<string, ManifestFile> };

export type CloudCard = {
  id: string;
  name: string;
  title: string;
  description: string;
  tags: string[];
  license: License | null;
  snapshot: string | null;
  size: number;
  files: number;
  opens: number;
  publisher?: { name: string; avatar?: string; official?: boolean };
  official?: boolean;
  published: string | null;
  cover?: string;
};
export type OwnCard = CloudCard & { public: boolean; latest: string | null; latestSize: number; updated: string; created: string; space?: string };
export type Progress = {
  onProgress?: (d: Download) => void;
  signal?: AbortSignal;
  progress?: (p: { done: number; total: number | null; message: string }) => void;
};

/** sealed: the sealing its chunks were named under (seal.ts Seal id); none when they are its plain pieces. */
export type Cached = { size: number; mtimeMs: number; sha256: string; chunks: string[]; sealed?: string };
/** The last auto sync of a folder (cloud-sync.ts): what it did, when, and why it stopped. */
export type SyncReport = {
  state: 'current' | 'saved' | 'pulled' | 'conflict' | 'error';
  at: string;
  snapshot?: string | null;
  /** conflict: the cloud's newer save, from another computer */
  theirs?: string;
  error?: string;
};
type State = {
  hub: string;
  dir: string;
  project: string;
  base: string | null;
  baseFiles: Record<string, string>;
  cache: Record<string, Cached>;
  sync?: SyncReport;
  /** The SHA-256 of the cover last sent to the cloud project (sendCover). */
  coverSha?: string;
};

const stateFile = (dir: string) => path.join(home(), 'cloud', `${idOf(dir)}.json`);
// a project moved to another folder stays bound to its cloud project
onMoved.add((from, to) => {
  if (!fs.existsSync(stateFile(from))) return;
  const s = JSON.parse(fs.readFileSync(stateFile(from), 'utf8')) as State;
  writeFileAtomic(stateFile(to), JSON.stringify({ ...s, dir: to }, null, 2));
  fs.rmSync(stateFile(from), { force: true });
});
function loadState(dir: string): State | null {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(dir), 'utf8')) as State;
    return s.hub === hubUrl() ? s : null;
  } catch {
    return null;
  }
}
function saveState(s: State) {
  fs.mkdirSync(path.dirname(stateFile(s.dir)), { recursive: true });
  writeFileAtomic(stateFile(s.dir), JSON.stringify(s));
}
/** The cloud project this folder is bound to, or null. */
export const cloudOf = (dir: string) => loadState(path.resolve(dir))?.project ?? null;
/** Only files in a snapshot of this very room can supply missing dependencies on its first upgrade. */
export function snapshotHashes(dir: string, room: string) {
  const s = loadState(path.resolve(dir));
  return s?.project === room && s.base ? s.baseFiles : undefined;
}
/** The folder's cloud project, the snapshot it last matched and its last auto sync; null when it is not in the cloud. */
export function bindingOf(dir: string): { project: string; base: string | null; sync?: SyncReport } | null {
  const s = loadState(path.resolve(dir));
  return s && { project: s.project, base: s.base, sync: s.sync };
}
/** Forgets the folder's cloud project (it was deleted: sync.md#delete): the folder stays, a project of this computer. */
export function unbind(dir: string, project: string) {
  if (loadState(path.resolve(dir))?.project === project) fs.rmSync(stateFile(path.resolve(dir)), { force: true });
}
/** Keeps the folder's last auto sync with its binding. */
export function recordSync(dir: string, sync: SyncReport) {
  const s = loadState(path.resolve(dir));
  if (s) saveState({ ...s, sync });
}
/** Whether the folder changed since it last matched the cloud: any file (work), or only its version history (history/),
 * which grows by itself with every change. Reads only files whose size or time changed. */
export function changesHere(dir: string, name: string): { any: boolean; work: boolean } {
  const d = path.resolve(dir);
  const s = loadState(d);
  if (!s) return { any: true, work: true };
  const now = manifestOf(d, name, { cache: s.cache });
  saveState({ ...s, cache: now.cache });
  const mine = Object.fromEntries(Object.entries(now.manifest.files).map(([r, f]) => [r, f.sha256]));
  const differ = (keep: (r: string) => boolean) => {
    const a = Object.entries(mine).filter(([r]) => keep(r));
    // A save from an older version may include device metadata. Ignoring it is not a local deletion.
    const b = Object.entries(s.baseFiles).filter(([r]) => keep(r) && !leftOut(r));
    return a.length !== b.length || a.some(([r, h]) => s.baseFiles[r] !== h);
  };
  const work = differ((r) => !r.startsWith('history/'));
  return { work, any: work || differ(() => true) };
}

const needAccount = (what: string) => {
  if (!token()) throw coded('account/signed_out', {}, `${what} needs an account: sign in first (hub_sign_in)`);
};

/** What an upload leaves out, by path relative to the project. */
export function leftOut(rel: string, folder = false): boolean {
  const s = rel.split('/');
  if (s[0] === 'out' || s[0] === '.moga' || s.includes('.build') || rel === 'history/written' || rel === 'library/waiting.json') return true;
  if (!folder && (rel.endsWith('.partial') || rel.endsWith('.moga-tmp') || (s[0] === 'chats' && !rel.endsWith('.json')))) return true;
  if (s[0] === 'fonts' || s[0] === 'pages' || s[0] === 'styles')
    return folder ? s.some((part) => part.startsWith('.') || part === 'node_modules') : !projectSource(rel);
  if (!folder && s[0] === 'packages') return syncKind(rel)?.when !== 'live';
  if (!folder && s[0] === 'components' && syncKind(rel)?.when === 'local') return true;
  if (s[0] === '.branches') return folder ? !['.branches', '.branches/records', '.branches/objects'].includes(rel) : !branchHash(rel);
  const name = s.at(-1)!;
  return (
    s.some((x) => x === '.git' || x === 'node_modules' || x === '.DS_Store' || x === 'Thumbs.db' || x === 'desktop.ini') ||
    name === '.env' ||
    name.startsWith('.env.') ||
    name.endsWith('.part') ||
    (s[0] === 'media' && s.some(halfCopy)) ||
    name.endsWith('.lock') ||
    (s[0] === 'history' && (s[1] === 'lock' || s[1] === 'branches'))
  );
}

type Entry = { rel: string; abs?: string; bytes?: Uint8Array; size: number; mtimeMs: number };
const LATER_LIST = 'library/media-later.json';

/** The files an upload takes, and what it leaves out that the person may want to know about. */
export function scan(dir: string): { entries: Entry[]; outside: string[] } {
  const entries: Entry[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (leftOut(rel, e.isDirectory())) continue;
      if (e.isDirectory()) walk(abs);
      else if (e.isFile()) {
        const st = fs.statSync(abs);
        entries.push({ rel, abs, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(dir);
  // the files still to come whose bytes are on the Hub are named by the manifest itself (manifestOf); the list keeps
  // only those it cannot name (a stretch of a .moga file on the web), so another computer still finds them
  const at = entries.findIndex((e) => e.rel === LATER_LIST);
  if (at >= 0) {
    const rest = mediaLater(dir).filter((x) => !pointer(x));
    if (rest.length) {
      const bytes = new TextEncoder().encode(JSON.stringify(rest, null, 2) + '\n');
      entries[at] = { rel: LATER_LIST, bytes, size: bytes.length, mtimeMs: 0 };
    } else entries.splice(at, 1);
  }
  // references and codebases are linked where they are on this computer: never uploaded
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as Record<string, unknown>;
  const refs = (config.references as string[] | undefined) ?? [];
  const bases = (config.codebases as { name: string; path: string }[] | undefined) ?? [];
  const outside = [...refs.filter((r) => path.isAbsolute(r)), ...bases.map((b) => b.path)];
  return { entries: entries.sort((a, b) => a.rel.localeCompare(b.rel)), outside };
}

const h = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');

/** A piece of a file: the index-th CHUNK bytes. */
function piece(e: Entry, index: number): Uint8Array {
  if (e.bytes) return e.bytes.subarray(index * CHUNK, (index + 1) * CHUNK);
  const fd = fs.openSync(e.abs!, 'r');
  try {
    const len = Math.max(0, Math.min(CHUNK, e.size - index * CHUNK));
    const b = Buffer.alloc(len);
    let at = 0;
    while (at < len) {
      const n = fs.readSync(fd, b, at, len - at, index * CHUNK + at);
      if (!n) break;
      at += n;
    }
    return b.subarray(0, at);
  } finally {
    fs.closeSync(fd);
  }
}

/** Whether a file goes to the Hub sealed in a sealed project: all but moga.json, which says how the rest is sealed. */
export const sealable = (rel: string) => rel !== 'moga.json';

/** A file's sha256 and its chunks' (from the cache while its size and time are unchanged, and its sealing). Sealed,
 * a chunk is named by the sha256 of its sealed bytes (seal.ts). */
function hashEntry(e: Entry, cache: Record<string, Cached>, seal: Seal | null = null): ManifestFile {
  const s = seal && sealable(e.rel) ? seal : null;
  const c = e.abs ? cache[e.rel] : undefined;
  if (c && c.size === e.size && c.mtimeMs === e.mtimeMs && c.sealed === s?.id) return { size: c.size, sha256: c.sha256, chunks: c.chunks };
  const whole = crypto.createHash('sha256');
  const pieces: Uint8Array[] = [];
  const chunks: string[] = [];
  for (let i = 0; i * CHUNK < e.size; i++) {
    const b = piece(e, i);
    whole.update(b);
    if (s) pieces.push(b);
    else chunks.push(h(b));
  }
  const sha256 = 'sha256-' + whole.digest('hex');
  // sealing needs the whole file's hash first: each piece's key comes from it
  if (s) pieces.forEach((b, i) => chunks.push(h(sealChunk(s, sha256, i, b))));
  const f = { size: e.size, sha256, chunks };
  if (e.abs) cache[e.rel] = { ...f, mtimeMs: e.mtimeMs, ...(s ? { sealed: s.id } : {}) };
  return f;
}

/** The manifest of a folder as it is now (hashes from the cache where nothing changed). A media file still to come
 * from the Hub (media-later.ts) is in it as the cloud names it: not here yet is not removed, so a save keeps it and a
 * pull or auto sync does not take it for a change here. */
export function manifestOf(dir: string, name: string, o: { cache?: Record<string, Cached> } = {}) {
  materializeBranches(dir);
  const { entries, outside } = scan(dir);
  const cache = o.cache ?? {};
  const seal = sealOf(dir);
  const files: Record<string, ManifestFile> = {};
  for (const e of entries) {
    const f = hashEntry(e, cache, seal);
    const hash = branchHash(e.rel);
    if (hash && f.sha256 !== 'sha256-' + hash) throw new Error(`Branch file hash mismatch: ${e.rel}`);
    files[e.rel] = f;
  }
  for (const [rel, f] of comingPointers(dir)) if (!files[rel] && !leftOut(rel)) files[rel] = f;
  return { manifest: { format: 1, name, files } as Manifest, entries, outside, cache };
}

/** A request to the Hub, given up after `ms` (hubTime) or when `init.signal` aborts. */
async function raw(p: string, init: RequestInit = {}, ms = hubTime.callMs): Promise<{ status: number; body: any }> {
  const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  let res: Response;
  let text: string;
  try {
    res = await fetch(hubUrl() + p, { ...init, signal, headers: { ...mogaAgent(), ...authed(), ...init.headers } });
    text = await res.text();
  } catch (e) {
    if (init.signal?.aborted) throw new Error('cancelled');
    const late = (e as Error).name === 'TimeoutError';
    throw new Transient(
      late ? `the online library did not answer within ${Math.round(ms / 1000)} s` : `the online library is unreachable (offline?): ${(e as Error).message}`,
    );
  }
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = { error: text || `the online library answered ${res.status}` };
  }
  return { status: res.status, body };
}

async function sendChunks(entries: Entry[], manifest: Manifest, o: Progress, seal: Seal | null = null): Promise<{ sent: number; bytes: number }> {
  const where = new Map<string, [Entry, number]>();
  for (const e of entries) manifest.files[e.rel].chunks.forEach((c, i) => where.set(c, [e, i]));
  // the bytes a chunk's name stands for: its piece, sealed in a sealed project (as hashEntry named it)
  const bytesOf = (e: Entry, i: number) => {
    const b = piece(e, i);
    return seal && sealable(e.rel) ? sealChunk(seal, manifest.files[e.rel].sha256, i, b) : b;
  };
  const all = [...where.keys()];
  const lacking: string[] = [];
  for (let i = 0; i < all.length; i += 1000) {
    const r = await call<{ missing: string[] }>('/v1/chunks/missing', {
      method: 'POST',
      body: JSON.stringify({ hashes: all.slice(i, i + 1000) }),
      headers: { ...authed(), 'content-type': 'application/json' },
    });
    lacking.push(...r.missing);
  }
  let bytes = 0;
  const total = lacking.reduce((n, c) => n + Math.min(CHUNK, where.get(c)![0].size - where.get(c)![1] * CHUNK), 0);
  // several at once, as opening does: one after another, each small file waits a whole round trip
  await inParallel(
    lacking,
    openTuning.upAtOnce,
    async (c, signal) => {
      const [e, i] = where.get(c)!;
      const b = bytesOf(e, i);
      // the network, a timeout, 408, 429 and 5xx are tried again (withRetry); another 4xx is the answer
      const put = async (stop: AbortSignal) => {
        const r = await raw(
          `/v1/chunks/${c}`,
          { method: 'PUT', body: b as unknown as BodyInit, signal: stop, headers: { 'content-type': 'application/octet-stream' } },
          hubTime.chunkMs,
        );
        if (r.status === 201) return;
        const why = r.body?.error ?? `upload failed (${r.status})`;
        if (r.status >= 500 || r.status === 408 || r.status === 429) throw new Transient(why);
        // a full space, as the Hub marks it: its other 413 is a chunk too large, which is not
        if (r.status === 413 && r.body?.full === true) throw Object.assign(coded('cloud/full', {}, why), { status: 413 });
        throw hubAnswer(r.status, why);
      };
      await Effect.runPromise(withRetry(put), { signal });
      bytes += b.length;
      o.progress?.({ done: bytes, total, message: `${e.rel}: uploading` });
    },
    undefined,
    undefined,
    o.signal,
  );
  return { sent: lacking.length, bytes };
}

export type SaveResult = {
  project: string;
  snapshot: string;
  files: number;
  size: number;
  /** bytes sent this time (the rest was in the cloud already) */
  uploaded: number;
  used: number;
  quota: number | null;
  /** files linked from elsewhere on this computer, which no upload takes */
  outside: string[];
};

/** The folders whose first cloud save is on its way (resolved paths): bound to their cloud project from its making,
 * with no snapshot yet, so not in their room yet either (live-sync.ts liveSyncStatus says connecting, not offline). */
const firstSaving = new Set<string>();
export const firstSaveRunning = (dir: string) => firstSaving.has(path.resolve(dir));

/** Saves the project to the cloud: a new snapshot, only its owner sees it. force: save even when another computer
 * saved since this folder last matched the cloud (that save stays in the history). */
export async function cloudSave(dir: string, name: string, o: Progress & { force?: boolean; space?: string } = {}): Promise<SaveResult> {
  const d = path.resolve(dir);
  const first = !loadState(d)?.base && !firstSaving.has(d);
  if (first) firstSaving.add(d);
  try {
    return await saveOnce(dir, name, o);
  } finally {
    if (first) firstSaving.delete(d);
  }
}
async function saveOnce(dir: string, name: string, o: Progress & { force?: boolean; space?: string }): Promise<SaveResult> {
  needAccount('saving to the cloud');
  const d = path.resolve(dir);
  // a view of someone's public link becomes one's own only through copy_shared, which asks its owner's leave
  if (viewIn(d)) throw new Error('this project is a view of a public link: copy it into your cloud with copy_shared instead');
  let s = loadState(d);
  const make = async () => {
    // space: an organization of theirs keeps it (hub/orgs.ts), else their own
    const created = await call<{ id: string }>('/v1/projects', {
      method: 'POST',
      body: JSON.stringify({ name, ...(o.space ? { space: o.space } : {}) }),
      headers: { ...authed(), 'content-type': 'application/json' },
    });
    const made: State = { hub: hubUrl(), dir: d, project: created.id, base: null, baseFiles: {}, cache: s?.cache ?? {} };
    saveState(made);
    return made;
  };
  await recoverIfPending(d);
  const { manifest, entries, outside, cache } = manifestOf(d, name, { cache: s?.cache });
  checkBranchSnapshot(d, manifest.files);
  s ??= await make();
  s.cache = cache;
  saveState(s);
  let r: Awaited<ReturnType<typeof commit>>;
  try {
    r = await commit(s.project, manifest, entries, { ...o, base: s.base, force: o.force, seal: sealOf(d) });
  } catch (e) {
    // one made here and never saved is let go by the Hub a day later (docs/decisions/sync.md#create): another is made
    // gone or being deleted, as the Hub answers it (404, 410): never read from the words, which may name its address
    const gone = hubStatus(e) === 404 || hubStatus(e) === 410;
    if (s.base !== null || !gone) throw e;
    s = await make();
    r = await commit(s.project, manifest, entries, { ...o, base: null, force: o.force, seal: sealOf(d) });
  }
  s.base = r.snapshot;
  s.baseFiles = Object.fromEntries(Object.entries(manifest.files).map(([p, f]) => [p, f.sha256]));
  saveState(s);
  // its card's picture goes with it; a cover that does not go stays for the next save
  await sendCover(d).catch(() => false);
  return { ...r, outside };
}

/** The most the Hub keeps of a cover (hub/projects.ts setCover). */
const MAX_COVER = 2 * 1024 * 1024;

/** Sends the folder's cover (project_cover's light picture) to its cloud project, the picture its card shows on the
 * Home and the Hub, when it changed since it was last sent. Nothing when the folder is not in the cloud, no one is
 * signed in, or it has no cover yet. Whether it sent one. */
export async function sendCover(dir: string): Promise<boolean> {
  const d = path.resolve(dir);
  const s = loadState(d);
  const file = path.join(d, COVER_FILE('light'));
  if (!s || s.hub !== hubUrl() || !token() || !fs.existsSync(file)) return false;
  const bytes = fs.readFileSync(file);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  if (s.coverSha === sha || bytes.length > MAX_COVER) return false;
  const r = await raw(`/v1/projects/${s.project}/cover`, { method: 'POST', body: bytes, headers: { 'content-type': 'image/png' } });
  if (r.status !== 200) throw new Error(r.body?.error ?? `sending the cover failed (${r.status})`);
  const now = loadState(d);
  if (now?.project === s.project) saveState({ ...now, coverSha: sha });
  return true;
}

async function commit(project: string, manifest: Manifest, entries: Entry[], o: Progress & { base?: string | null; force?: boolean; seal?: Seal | null }) {
  let uploaded = (await sendChunks(entries, manifest, o, o.seal)).bytes;
  for (let again = 0; ; again++) {
    const r = await raw(`/v1/projects/${project}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({ manifest, projectFiles: true, projectSources: true, base: o.base ?? null, ...(o.force ? { force: true } : {}) }),
      headers: { 'content-type': 'application/json' },
    });
    if (r.status === 201)
      return {
        project,
        snapshot: r.body.snapshot as string,
        files: r.body.files as number,
        size: r.body.size as number,
        uploaded,
        used: r.body.used,
        quota: r.body.quota,
      };
    // chunks the Hub swept between asking and saving: send them again, once
    if (r.status === 409 && r.body?.missing && !again) {
      uploaded += (await sendChunks(entries, manifest, o, o.seal)).bytes;
      continue;
    }
    throw hubAnswer(r.status, r.body?.error ?? `saving failed (${r.status})`);
  }
}

/** The person's cloud projects, what they use and may keep, and which of them are on this computer (dir). */
/** max_projects: how many cloud projects that space may keep (Free: 3, hub/plans.ts projectsOf), null for no limit;
 * counted: how many count against it. An older Hub says neither. */
export type CloudList = { projects: OwnCard[]; used: number; quota: number | null; max_projects?: number | null; counted?: number };
export async function cloudProjects(space?: string): Promise<Omit<CloudList, 'projects'> & { projects: (OwnCard & { dir?: string })[] }> {
  needAccount('cloud projects');
  const q = space ? `?space=${encodeURIComponent(space)}` : '';
  const r = await call<CloudList>(`/v1/me/projects${q}`, { headers: authed() });
  const here = new Map<string, string>();
  try {
    for (const f of fs.readdirSync(path.join(home(), 'cloud'))) {
      const s = JSON.parse(fs.readFileSync(path.join(home(), 'cloud', f), 'utf8')) as State;
      // only the folder's own binding: a stale one for the same folder (left by a path that changed) would open this
      // cloud project in a folder now bound to another (bindingOf reads the same file)
      if (s.hub === hubUrl() && path.join(home(), 'cloud', f) === stateFile(s.dir) && fs.existsSync(path.join(s.dir, 'moga.json'))) here.set(s.project, s.dir);
    }
  } catch {
    // nothing bound yet
  }
  return { ...r, projects: r.projects.map((p) => (here.has(p.id) ? { ...p, dir: here.get(p.id) } : p)) };
}

/** Moves this folder's cloud project to another space: the person's own (their id) or an organization of theirs. */
/** Moves the cloud project of dir (or the one named by id) to another space. */
export async function cloudMove(dir: string, space: string, id?: string): Promise<OwnCard> {
  needAccount('moving a cloud project');
  const project = id ?? loadState(path.resolve(dir))?.project;
  if (!project) throw new Error('this project is not in the cloud yet: save it first (cloud_save)');
  return call<OwnCard>(`/v1/projects/${encodeURIComponent(project)}/move`, {
    method: 'POST',
    body: JSON.stringify({ space }),
    headers: { ...authed(), 'content-type': 'application/json' },
  });
}

type Info = (CloudCard | OwnCard) & { snapshots?: { id: string; size: number; files: number; public: boolean; created: string }[] };
const info = (id: string) => call<Info>(`/v1/projects/${encodeURIComponent(id)}`, { headers: authed() });
export const projectInfo = info;

/** How many files a project opens with at once. Opening the 224-file sample (12.4 MB) took 7.7 s at 6, 4.6 s at 12,
 * 2.5 s at 24, 1.7 s at 48 and 2.4 s at 96; with 150 ms more latency 12.2 s at 6, 2.8 s at 48. A setting, so a
 * benchmark can try others. */
export const openTuning = { atOnce: 48, upAtOnce: 8, budget: 256 * 1024 * 1024 };
/** A file of a snapshot, its chunks one after another, checked whole; onBytes hears each new byte of them as it comes (a
 * large file moves a bar while it downloads, not only once it is in). seal opens a sealed project's chunks (seal.ts). */
export async function fetchFile(
  project: string,
  rel: string,
  f: ManifestFile,
  o: Progress & { onBytes?: (n: number) => void; seal?: Seal | null },
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (const c of f.chunks) {
    let seen = 0;
    const heard = (d: Download) => {
      o.onProgress?.(d);
      if (d.received > seen) o.onBytes?.(d.received - seen);
      seen = Math.max(seen, d.received);
    };
    parts.push(
      await download(`${hubUrl()}/v1/chunks/${c}?${project.startsWith('share=') ? project : `project=${project}`}`, {
        label: rel,
        headers: authed(),
        sha256: c,
        key: `cloud-${c.slice(7, 39)}`,
        maxBytes: CHUNK + SEAL_OVERHEAD,
        ...(o.onProgress || o.onBytes ? { onProgress: heard } : {}),
        ...(o.signal ? { signal: o.signal } : {}),
      }),
    );
  }
  return openFile(parts, f, o.seal, rel);
}

/** One file's hashes as a snapshot names it (live sync's bytes, sync.md#media): from the cache while its size, time and
 * sealing are the same. */
export function hashFile(abs: string, rel: string, cache: Record<string, Cached>, seal: Seal | null = null): ManifestFile {
  const st = fs.statSync(abs);
  return hashEntry({ rel, abs, size: st.size, mtimeMs: st.mtimeMs }, cache, seal);
}
/** A media file of a live-synced project as its room is to name it (sync.md#media): still to come, as the cloud names
 * it; else its hashes here, sealed in an end-to-end encrypted project. On a device without that project's key, what the
 * room has (`room`), so it is never sent plain nor taken for removed; with nothing in the room either, it throws. */
export function livePointer(dir: string, rel: string, cache: Record<string, Cached>, room: unknown): unknown {
  const coming = comingPointer(dir, rel);
  if (coming) return { $bytes: { size: coming.size, sha256: coming.sha256, chunks: coming.chunks } } satisfies Bytes;
  let seal: Seal | null;
  try {
    seal = sealOf(dir);
  } catch (e) {
    if (room === undefined) throw e;
    return structuredClone(room);
  }
  const { size, sha256, chunks } = hashFile(path.join(dir, rel), rel, cache, seal);
  return { $bytes: { size, sha256, chunks } } satisfies Bytes;
}
/** Takes room in the space for one file of a live-synced project's room before its first chunk (sync.md#media-quota).
 * Throws "the cloud space is full: …" (with used, quota and need on the error) when it does not fit; a Hub from before
 * reservations answers 404 and the upload goes on as it did. */
export async function reserveFile(project: string, f: ManifestFile): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${hubUrl()}/v1/projects/${encodeURIComponent(project)}/reserve`, {
      method: 'POST',
      headers: { ...mogaAgent(), ...authed(), 'content-type': 'application/json' },
      body: JSON.stringify({ sha256: f.sha256, size: f.size, chunks: f.chunks }),
    });
  } catch (e) {
    throw coded('hub/offline', {}, `the online library is unreachable (offline?): ${(e as Error).message}`);
  }
  if (res.ok || res.status === 404) return;
  const b = (await res.json().catch(() => ({}))) as { error?: string; used?: number; quota?: number | null; need?: number };
  const message = b.error ?? `the online library answered ${res.status}`;
  if (res.status === 413) throw Object.assign(coded('cloud/full', {}, message), { status: 413, full: { used: b.used, quota: b.quota, need: b.need } });
  throw hubAnswer(res.status, message);
}

/** Sends one file's chunks the Hub lacks (none again after a cut: it resumes at the next chunk); sealed, in a sealed
 * project, as hashFile named them. */
export async function uploadFile(
  abs: string,
  rel: string,
  f: ManifestFile,
  o: Progress & { seal?: Seal | null } = {},
): Promise<{ sent: number; bytes: number }> {
  const st = fs.statSync(abs);
  return sendChunks([{ rel, abs, size: st.size, mtimeMs: st.mtimeMs }], { format: 1, name: rel, files: { [rel]: f } }, o, o.seal);
}
/** One file of a live-synced project (its room's cloud project), fetched by its chunks and checked whole. */
export const fetchBytes = (project: string, rel: string, f: ManifestFile, o: Progress & { onBytes?: (n: number) => void; seal?: Seal | null } = {}) =>
  fetchFile(project, rel, f, o);

export function writeInto(dir: string, rel: string, bytes: Uint8Array) {
  const hash = branchHash(rel);
  if (rel.startsWith('.branches/') && (!hash || h(bytes) !== 'sha256-' + hash)) throw new Error(`Invalid branch file: ${rel}`);
  const f = checkedPath(dir, ...rel.split('/'));
  if (!path.resolve(f).startsWith(path.resolve(dir) + path.sep)) throw new Error(`${rel} is outside the project`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (hash) publish(f, bytes);
  else fs.writeFileSync(f, bytes);
}

export const freeDir = (name: string) => {
  const base = name.replace(/[\\/:*?"<>|]/g, '-') || 'project';
  const root = path.join(home(), 'projects');
  let d = path.join(root, base);
  for (let n = 2; fs.existsSync(d); n++) d = path.join(root, `${base}-${n}`);
  return d;
};

export type OpenResult = ProjectEntry & { cloud: string; snapshot: string; own: boolean; files: number; size: number; later?: number };

/** Opens a project from the Hub as a new folder under the MOGA home's projects/: one of your own cloud projects (its
 * newest snapshot, or `snapshot`; the folder is bound to it, so saving it saves there), or anyone's public project (a
 * copy that is yours from then on; moga.json remembers where it came from and under which license). */
export async function cloudOpen(id: string, o: Progress & { snapshot?: string; name?: string; later?: boolean } = {}): Promise<OpenResult> {
  const p = await info(id);
  const own = 'latest' in p && p.latest !== undefined;
  const sid = o.snapshot ?? (own ? (p as OwnCard).latest : p.snapshot);
  if (!sid) throw new Error(own ? 'this cloud project has no snapshot yet' : 'this project is not public');
  const manifest = await call<Manifest>(`/v1/projects/${encodeURIComponent(id)}/snapshots/${sid}${own ? '' : '?open=1'}`, { headers: authed() });
  for (const rel of Object.keys(manifest.files)) if (leftOut(rel)) delete manifest.files[rel];
  const dir = freeDir(o.name || (own ? p.name : p.title || p.name));
  // the project opens before its large media are in (fetch_media brings them), one's own too: until one is here, the
  // manifest and live sync take it as the cloud names it (manifestOf, live-copy.ts read), never as removed
  const later = o.later ? Object.entries(manifest.files).filter(([rel, f]) => comesLater(rel, f.size)) : [];
  const files = Object.entries(manifest.files).filter(([rel]) => !later.some(([r]) => r === rel));
  const total = files.reduce((n, [, f]) => n + f.size, 0);
  // one entry for the whole project (downloads lists it, the Studio follows it): its files are many small requests
  const all = downloadGroup(`cloud:${id}`, own ? p.name : p.title || p.name, total, { signal: o.signal, onProgress: o.onProgress });
  let done = 0;
  try {
    // moga.json first, never sealed: it says whether and how the rest is (seal.ts), and this device must hold that key
    const config = files.find(([rel]) => rel === 'moga.json');
    if (config) writeInto(dir, 'moga.json', await fetchFile(id, 'moga.json', config[1], { signal: all.signal }));
    const seal = sealOf(dir);
    // several files at once: one after another, each small file waits a whole round trip (224 files took a minute)
    await inParallel(
      files.filter(([rel]) => rel !== 'moga.json'),
      openTuning.atOnce,
      async ([rel, f], signal) => {
        let counted = 0;
        const count = (n: number) => {
          n = Math.min(n, f.size - counted);
          counted += n;
          all.add(n);
        };
        writeInto(dir, rel, f.size ? await fetchFile(id, rel, f, { signal, onBytes: count, seal }) : new Uint8Array());
        done += f.size;
        all.add(f.size - counted);
        o.progress?.({ done, total, message: rel });
      },
      ([, f]) => f.size,
      openTuning.budget,
      all.signal,
    );
    all.end();
  } catch (e) {
    all.end(e);
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  if (own) {
    const baseFiles = Object.fromEntries(Object.entries(manifest.files).map(([r, f]) => [r, f.sha256]));
    saveState({ hub: hubUrl(), dir: path.resolve(dir), project: id, base: sid, baseFiles, cache: {} });
  } else {
    const cfg = path.join(dir, 'moga.json');
    const m = JSON.parse(fs.readFileSync(cfg, 'utf8'));
    m.from = { hub: hubUrl(), project: id, snapshot: sid, title: p.title, license: p.license, ...(p.publisher ? { publisher: p.publisher.name } : {}) };
    fs.writeFileSync(cfg, JSON.stringify(m, null, 2) + '\n');
  }
  if (later.length)
    addLater(
      dir,
      later.map(([rel, f]) => ({ path: rel, size: f.size, from: { cloud: id, hub: hubUrl(), sha256: f.sha256, chunks: f.chunks } })),
    );
  return {
    ...openProject(dir),
    cloud: id,
    snapshot: sid,
    own,
    files: Object.keys(manifest.files).length,
    size: total,
    ...(later.length ? { later: later.length } : {}),
  };
}

/** Brings what another computer saved into this folder: when nothing changed here since the folder last matched the
 * cloud, the changed files are written and the removed ones removed; otherwise nothing here changes and the cloud's
 * newest is opened as a project beside it. */
export async function cloudPull(
  dir: string,
  o: Progress & { open?: boolean } = {},
): Promise<
  { updated: string[]; removed: string[]; snapshot: string } | { conflict: true; opened?: OpenResult; theirs: string } | { current: true; snapshot: string }
> {
  needAccount('pulling from the cloud');
  const d = path.resolve(dir);
  const s = loadState(d);
  if (!s) throw new Error('this project is not in the cloud yet (cloud_save saves it)');
  const p = (await info(s.project)) as OwnCard;
  if (!p.latest) throw new Error('the cloud has no snapshot of it');
  if (p.latest === s.base) return { current: true, snapshot: p.latest };
  const now = manifestOf(d, p.name, { cache: s.cache });
  s.cache = now.cache;
  saveState(s);
  const mine = Object.fromEntries(Object.entries(now.manifest.files).map(([r, f]) => [r, f.sha256]));
  const theirs = await call<Manifest>(`/v1/projects/${s.project}/snapshots/${p.latest}`, { headers: authed() });
  for (const rel of Object.keys(theirs.files)) if (leftOut(rel)) delete theirs.files[rel];
  // version history grows by itself with every change (history.ts): it is not what decides whether this folder
  // changed, and its files are only ever added to, so a pull adds the cloud's and removes none of this folder's. A
  // file changed here to just what the cloud now has (both computers found a moved file, and wrote the media table the
  // same way) is no conflict either.
  // Immutable branch records and objects also grow by union. An offline fork is retained and included in the next save.
  const additive = (r: string) => r.startsWith('history/') || !!branchHash(r);
  const changedHere = [...new Set([...Object.keys(mine), ...Object.keys(s.baseFiles)])].some(
    (r) => !additive(r) && !leftOut(r) && mine[r] !== s.baseFiles[r] && mine[r] !== theirs.files[r]?.sha256,
  );
  // open: false (auto sync) leaves both as they are, for the person to choose
  if (changedHere)
    return o.open === false
      ? { conflict: true, theirs: p.latest }
      : { conflict: true, theirs: p.latest, opened: await cloudOpen(s.project, { ...o, snapshot: p.latest, name: `${p.name} (cloud)` }) };
  const updated: string[] = [];
  const changed = Object.entries(theirs.files).filter(([rel, f]) => mine[rel] !== f.sha256);
  // their moga.json first, never sealed: it says how the rest of their save is sealed (seal.ts)
  const config = changed.find(([rel]) => rel === 'moga.json');
  if (config) {
    writeInto(d, 'moga.json', await fetchFile(s.project, 'moga.json', config[1], o));
    updated.push('moga.json');
  }
  const seal = sealOf(d);
  // fetched together like an open; a file is written as it arrives, so a failure leaves base as it was and pulls again
  await inParallel(
    changed.filter(([rel]) => rel !== 'moga.json'),
    openTuning.atOnce,
    async ([rel, f], signal) => {
      const bytes = f.size ? await fetchFile(s.project, rel, f, { ...o, signal, seal }) : new Uint8Array();
      writeInto(d, rel, rel === COMMITS && mine[rel] ? bothLogs(fs.readFileSync(checkedPath(d, ...rel.split('/'))), bytes) : bytes);
      // a file still to come is here now, in the cloud's newer version
      dropLater(d, rel);
      updated.push(rel);
    },
    ([, f]) => f.size,
    openTuning.budget,
    o.signal,
  );
  updated.sort();
  const removed = Object.keys(mine).filter((r) => !theirs.files[r] && !additive(r));
  for (const r of removed) {
    fs.rmSync(checkedPath(d, ...r.split('/')), { force: true });
    dropLater(d, r);
  }
  s.base = p.latest;
  s.baseFiles = Object.fromEntries(Object.entries(theirs.files).map(([r, f]) => [r, f.sha256]));
  saveState(s);
  return { updated, removed, snapshot: p.latest };
}

const COMMITS = 'history/commits.jsonl';
/** The version history is one line per change, only ever added to: a pull keeps this folder's lines and adds the cloud's. */
function bothLogs(mine: Uint8Array, theirs: Uint8Array): Uint8Array {
  const lines = (b: Uint8Array) => new TextDecoder().decode(b).split('\n').filter(Boolean);
  const have = new Set(lines(theirs));
  return new TextEncoder().encode([...lines(theirs), ...lines(mine).filter((l) => !have.has(l))].join('\n') + '\n');
}

const ownerCall = (id: string, what: string, p: string, init: RequestInit) => {
  needAccount(what);
  return call<any>(`/v1/projects/${encodeURIComponent(id)}${p}`, { ...init, headers: { ...authed(), ...init.headers } });
};
/** Deletes a cloud project and its snapshots; folders on computers stay as they are. */
export function deleteCloudProject(id: string): Promise<{ id: string; deleted: boolean; snapshots: number }> {
  return ownerCall(id, 'deleting a cloud project', '', { method: 'DELETE' }).then((r) => {
    try {
      for (const f of fs.readdirSync(path.join(home(), 'cloud'))) {
        const file = path.join(home(), 'cloud', f);
        if ((JSON.parse(fs.readFileSync(file, 'utf8')) as State).project === id) fs.rmSync(file);
      }
    } catch {
      // nothing bound here
    }
    return r;
  });
}
export type { HubUser };
