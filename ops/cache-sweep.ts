// One total for what every project's caches hold on a volume (docs/decisions/frame-supply.md#disk-total, #2380). Each
// cache keeps to its own share as it is written (ops/disk-budget.ts), but every project had the whole total to itself, and
// one not opened for months kept all it held. Now each project's cache folder is on a list in the MOGA home, and a sweep
// looks at all of them:
// - `<home>/caches/<hash>.json` { out }: one file a project, written by whichever process opens it, so no two write one.
// - The sweep is upkeep: a while after `moga serve` starts, then now and then. One process does it at a time; another that
//   finds it held leaves it, and a holder that ended is found out (the lock of ops/footage-cache.ts claimProxy).
// - Past the total, or where the volume has little free above its floor, files go: what is cheapest to make again first
//   (KEEP_ORDER), in each kind the one used longest ago, whichever project's, down to nine tenths. A file used in the
//   last IN_USE_MS stays, looked at again just before it would go. What a writer that ended left behind goes too.
// A person sees what is held, by project and kind, and empties it all or one project's (Settings › General): the same
// sweep, down to nothing.
// Nothing here is a person's: every file listed can be made again from its project.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './home.ts';
import { cacheTotal, freeFloor, IN_USE_MS, KEEP_ORDER, leftBehind, type CacheKind } from './disk-budget.ts';
import { claimProxy, clipUsed, letGoClip } from './footage-cache.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** Swept down to this share of what the caches may hold, so the next writes do not call for a sweep again at once. */
const DOWN_TO = 0.9;
/** Where each kind is under a project's out/ folder. */
const FOLDERS: Record<CacheKind, string> = {
  footage: 'footage',
  baked: path.join('baked', 'engine'),
  pages: path.join('baked', 'pages'),
  frames: path.join('cache', 'frames'),
  covers: 'covers',
  strips: 'strips',
};

const listDir = () => path.join(home(), 'caches');
const noted = new Set<string>();
/** Puts a project's caches on the device's list. */
export function noteCaches(projectDir: string): void {
  const out = path.join(path.resolve(projectDir), 'out');
  const file = path.join(listDir(), crypto.createHash('sha1').update(out).digest('hex').slice(0, 16) + '.json');
  if (noted.has(file)) return;
  noted.add(file);
  try {
    if (fs.existsSync(file)) return;
    fs.mkdirSync(listDir(), { recursive: true });
    writeFileAtomic(file, JSON.stringify({ out }) + '\n');
  } catch {
    // a MOGA home that cannot be written keeps no list: each project keeps to its own shares, as before
  }
}

/** The projects' out/ folders on the list. One whose project is gone, from a folder still there, leaves it; a whole
 * folder missing may be a drive not plugged in. */
async function listed(): Promise<string[]> {
  const names = await fs.promises.readdir(listDir()).catch(() => []);
  const outs: string[] = [];
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    const file = path.join(listDir(), name);
    try {
      const { out } = JSON.parse(await fs.promises.readFile(file, 'utf8')) as { out: string };
      const project = path.dirname(out);
      if (fs.existsSync(out)) outs.push(out);
      else if (!fs.existsSync(project) && fs.existsSync(path.dirname(project))) await fs.promises.rm(file, { force: true });
    } catch {
      // being written, or not one of ours
    }
  }
  return outs;
}

type Entry = { kind: CacheKind; at: string; size: number; used: number };
/** What is under a folder, in bytes. */
async function bytesUnder(dir: string): Promise<number> {
  let n = 0;
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) n += await bytesUnder(at);
    else n += (await fs.promises.stat(at).catch(() => undefined))?.size ?? 0;
  }
  return n;
}

/** What a project's caches hold: each file, or for footage each clip's folder, whose stills and proxy go together.
 * `tidy` removes what a writer that ended left behind. */
async function held(out: string, now: number, tidy: boolean): Promise<Entry[]> {
  const all: Entry[] = [];
  for (const kind of KEEP_ORDER) {
    const dir = path.join(out, FOLDERS[kind]);
    for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.isDirectory() !== (kind === 'footage') || e.name.endsWith('.writer')) continue;
      const at = path.join(dir, e.name);
      const st = await fs.promises.stat(at).catch(() => undefined);
      if (!st) continue;
      if (tidy && leftBehind(e.name, st.mtimeMs, now)) await fs.promises.rm(at, { recursive: true, force: true }).catch(() => {});
      else if (!/(\.part|\.tmp)$|^\.part-/.test(e.name)) all.push({ kind, at, size: e.isDirectory() ? await bytesUnder(at) : st.size, used: st.mtimeMs });
    }
  }
  return all;
}

/** Lets go of one, unless it was used since it was listed. */
async function letGo(e: Entry, now: () => number): Promise<boolean> {
  const st = await fs.promises.stat(e.at).catch(() => undefined);
  if (!st) return false;
  const used = Math.max(st.mtimeMs, e.kind === 'footage' ? clipUsed(e.at) : 0);
  if (now() - used < IN_USE_MS) return false;
  if (e.kind === 'footage') return letGoClip(e.at);
  return fs.promises.rm(e.at).then(
    () => true,
    () => false, // open in another program on Windows
  );
}

export type Volume = { size: number; free: number };
const volumeOf = async (dir: string): Promise<Volume | undefined> => {
  const s = await fs.promises.statfs(dir).catch(() => undefined);
  return s?.blocks ? { size: s.blocks * s.bsize, free: s.bavail * s.bsize } : undefined;
};

export type Swept = { projects: number; allowed: number; before: number; bytes: number; removed: number };
/** Brings every project's caches (`only`: those of one out/ folder) under one total on each volume: what each held and
 * holds now, or nothing when another process is at it. */
export async function sweepCaches(
  o: { now?: () => number; only?: string; total?: (out: string) => number; volume?: (out: string) => Promise<Volume | undefined> } = {},
): Promise<Swept[] | undefined> {
  const now = o.now ?? Date.now;
  const outs = (await listed()).filter((out) => !o.only || out === o.only);
  if (!outs.length) return [];
  const release = claimProxy(path.join(listDir(), 'sweep'));
  if (!release) return undefined;
  try {
    const volumes = new Map<number, string[]>();
    for (const out of outs) {
      const dev = (await fs.promises.stat(out).catch(() => undefined))?.dev;
      if (dev !== undefined) volumes.set(dev, [...(volumes.get(dev) ?? []), out]);
    }
    const swept: Swept[] = [];
    for (const here of volumes.values()) {
      const all: Entry[] = [];
      for (const out of here) all.push(...(await held(out, now(), true)));
      const before = all.reduce((n, e) => n + e.size, 0);
      const v = await (o.volume ?? volumeOf)(here[0]);
      // a write stops short of the volume's floor (leavesRoom), so what the volume can hold is never passed as the total
      // is: caches near it are at their most, and unless room is made there every new frame is refused for good
      const most = v ? Math.max(0, before + v.free - freeFloor(v.size)) * DOWN_TO : Infinity;
      const allowed = Math.min((o.total ?? cacheTotal)(here[0]), most);
      let bytes = before;
      let removed = 0;
      if (before > allowed) {
        const rank = (e: Entry) => KEEP_ORDER.indexOf(e.kind);
        for (const e of all.sort((a, b) => rank(b) - rank(a) || a.used - b.used)) {
          if (bytes <= allowed * DOWN_TO) break;
          if (now() - e.used < IN_USE_MS || !(await letGo(e, now))) continue;
          bytes -= e.size;
          removed++;
        }
      }
      swept.push({ projects: here.length, allowed, before, bytes, removed });
    }
    return swept;
  } finally {
    release();
  }
}

/** What the caches hold, as Settings is told (core/settings-rpc.ts CachesHeld). */
type CachesHeld = { bytes: number; most: number; kinds: Partial<Record<CacheKind, number>>; projects: { dir: string; bytes: number }[] };
/** Every project's caches on this device: what each holds, and by kind, the most first; `most` is what they may hold
 * together on the volumes they are on. Only looks. */
export async function cachesHeld(): Promise<CachesHeld> {
  const kinds: Partial<Record<CacheKind, number>> = {};
  const projects: CachesHeld['projects'] = [];
  const volumes = new Map<number, number>();
  for (const out of await listed()) {
    const dev = (await fs.promises.stat(out).catch(() => undefined))?.dev;
    if (dev === undefined) continue;
    if (!volumes.has(dev)) volumes.set(dev, cacheTotal(out));
    let bytes = 0;
    for (const e of await held(out, Date.now(), false)) {
      bytes += e.size;
      kinds[e.kind] = (kinds[e.kind] ?? 0) + e.size;
    }
    projects.push({ dir: path.dirname(out), bytes });
  }
  projects.sort((a, b) => b.bytes - a.bytes);
  return { bytes: projects.reduce((n, p) => n + p.bytes, 0), most: [...volumes.values()].reduce((n, b) => n + b, 0), kinds, projects };
}

/** How long emptying waits for another process's sweep to end. */
const EMPTY_WAIT_MS = 30_000;
/** Empties the caches a person asked to: every project's, or one's (its folder). What was used in the last IN_USE_MS
 * stays. The bytes given back. */
export async function emptyCaches(project?: string): Promise<{ freed: number }> {
  const only = project && path.join(path.resolve(project), 'out');
  const until = Date.now() + EMPTY_WAIT_MS;
  for (;;) {
    const swept = await sweepCaches({ total: () => 0, only });
    if (swept) return { freed: swept.reduce((n, v) => n + v.before - v.bytes, 0) };
    if (Date.now() > until) throw new Error('MOGA is already cleaning its caches; try again in a moment');
    await new Promise((done) => setTimeout(done, 200));
  }
}

/** The first sweep waits until opening a project is over with, and the next until caches could have grown again. */
const FIRST_MS = 2 * 60_000;
const EVERY_MS = 30 * 60_000;
/** Sweeps now and then for as long as this process serves. */
export function keepSwept(): void {
  const next = (ms: number) =>
    setTimeout(async () => {
      await sweepCaches().catch((e) => console.error(`MOGA: the caches were not swept: ${(e as Error).message}`));
      next(EVERY_MS);
    }, ms).unref();
  next(FIRST_MS);
}
