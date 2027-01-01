// The engine preview's baked frames (docs/decisions/web.md section 7): a frame the preview could not draw in time,
// read back once, kept losslessly as MOG2 (engine/src/baked.rs) under its key (the engine's `key`, an XXH3-128 of
// everything it draws and the project's files), and shown from there the next time it plays. They live in
// out/baked/engine/, this computer's cache (in OPFS on the web), kept to the preview's bake budget: past it, the
// frames used (written or read) longest ago go first. The preview, and the desktop's native stage (the engine's frame
// cache, engine/src/frame_cache/disk.rs), read them as files (/baked/engine/<key>.rgba.z) and write them here (PUT);
// `bakedStamp` is the word for the project's files that every key includes; the desktop's preview takes the files its
// composition names one by one (`namedStamp`).
//
// The frames `<Html>` pages gave are kept the same way in out/baked/pages/ (kind `pages`), named by the engine
// (engine/src/outside/mod.rs `frame_name`), as the desktop's engine keeps them itself (cache.rs): one store, wherever
// the page was drawn. Their budget is PAGE_FRAME_BUDGET.
import fs from 'node:fs';
import path from 'node:path';
import { createXXHash128 } from 'hash-wasm';
import crypto from 'node:crypto';
import { frameReadBudget, GIB, MIB, bakeBudget, leavesRoom, noteHeld, PAGE_FRAME_BUDGET, TAB_BUDGET, within } from './disk-budget.ts';

export const BAKED_ENGINE = path.join('out', 'baked', 'engine');
/** Which baked frames: the engine preview's whole frames, or `<Html>` pages' own. */
export type BakedKind = 'engine' | 'pages';
const FOLDER: Record<BakedKind, string> = { engine: BAKED_ENGINE, pages: path.join('out', 'baked', 'pages') };
const budgetOf = (kind: BakedKind, inTab: boolean) =>
  kind === 'engine' ? bakeBudget(inTab) : inTab ? Math.min(PAGE_FRAME_BUDGET, TAB_BUDGET) : PAGE_FRAME_BUDGET;
const NAME = /^[0-9a-f]{32}\.rgba\.z$/;
/** A frame on its way to its name (`putBakedFrame`); one older than PART_AGE was left by a writer that stopped. */
const PART = /^[0-9a-f]{32}\.rgba\.z\..+\.part$/;
const PART_AGE = 60_000;
/** What a baked frame may weigh: a 4K frame is 1.3–2.7 MB as MOG2; one stored raw is 33 MB. */
const MOST = 64 * 2 ** 20;
// past the budget the folder drops a fifth at once, so a long bake does not drop a frame for every frame it writes
const LOW_WATER = 0.8;

/** The file a baked frame named `name` is kept in, or null for a name that is not a key's. */
export function bakedFramePath(projectDir: string, name: string, kind: BakedKind = 'engine'): string | null {
  return NAME.test(name) ? path.join(projectDir, FOLDER[kind], name) : null;
}

type Progress = { offset: number; state: Uint8Array; expected: Buffer };
type Check = { stamp: string; result: boolean | Progress };
const stampOf = (s: fs.BigIntStats) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/');
const chunk = MIB / 4; // sched: upkeep via holdMemory, leaving room for the hash and its saved state

// A scan checks metadata even after spending its allowance. Keep two windows, including failed
// checks and unfinished hashes, so neither a corrupt file nor a timeout pins us at the start.
export function frameScanner(budget = frameReadBudget()) {
  const checked = new Map<string, Check>();
  const active = new Set<{ stopped: boolean }>();
  let waiting: ((start: boolean) => void) | undefined;

  return async function cachedFrames(projectDir: string, names: string[], signal?: AbortSignal): Promise<string[]> {
    if (names.length > 256) throw new Error('Too many frame names');
    if (signal?.aborted) return [];
    // Only the latest request waits. The oldest scan yields after its current I/O.
    while (active.size >= 2) {
      waiting?.(false);
      let resume!: (start: boolean) => void;
      const next = new Promise<boolean>((resolve) => {
        resume = resolve;
      });
      waiting = resume;
      active.values().next().value!.stopped = true;
      const cancel = () => resume(false);
      signal?.addEventListener('abort', cancel, { once: true });
      const start = await next;
      signal?.removeEventListener('abort', cancel);
      if (waiting === resume) waiting = undefined;
      if (!start || signal?.aborted) return [];
    }
    const scan = { stopped: false };
    active.add(scan);
    const stopped = () => scan.stopped || signal?.aborted;
    const claim = budget();
    let release: (() => void) | undefined;
    let buffer: Buffer | undefined;
    let hash: Awaited<ReturnType<typeof createXXHash128>> | undefined;

    async function present(file: string, name: string) {
      const stat = await fs.promises.lstat(file, { bigint: true });
      if (stopped() || !stat.isFile() || stat.size <= 36n || stat.size > MOST) return false;
      const stamp = stampOf(stat);
      const prior = checked.get(file);
      const known = prior?.stamp === stamp ? prior.result : undefined;
      if (known !== undefined) {
        checked.delete(file);
        checked.set(file, prior!);
        if (typeof known === 'boolean') return known;
      }
      const size = Number(stat.size);
      let offset = known?.offset ?? 0;
      const take = () => claim(Math.min(chunk, size - offset), offset ? 1 : 20);
      let count = take();
      if (!count) return false;
      if (!release) {
        // The web store uses bakedFramePath too, without the desktop's memory ledger.
        const { holdMemorySoon } = await import('./memory-lease.ts');
        if (stopped()) return false;
        release = await holdMemorySoon(MIB / GIB, { class: 'upkeep' });
        if (!release) return false;
      }
      buffer ??= Buffer.allocUnsafe(chunk);
      hash ??= await createXXHash128();
      if (stopped()) return false;
      const handle = await fs.promises.open(file, 'r');
      try {
        if (stopped() || stampOf(await handle.stat({ bigint: true })) !== stamp) return false;
        let expected = known?.expected;
        if (known) hash.load(known.state);
        else hash.init().update(name);
        if (stopped()) return false;
        while (count) {
          const { bytesRead } = await handle.read(buffer, 0, count, offset);
          if (bytesRead !== count) return false;
          if (!offset) {
            if (buffer.toString('latin1', 0, 4) !== 'MOG2') return remember(false);
            expected = Buffer.from(buffer.subarray(4, 20));
          }
          hash.update(buffer.subarray(offset ? 0 : 20, count));
          offset += count;
          if (offset === size) {
            if (!stopped() && stampOf(await fs.promises.lstat(file, { bigint: true })) !== stamp) return false;
            return remember(expected!.equals(hash.digest('binary')));
          }
          if (stopped()) break;
          count = take();
        }
        return remember({ offset, expected: expected!, state: hash.save() });
      } finally {
        await handle.close();
      }

      function remember(result: Check['result']) {
        if (checked.get(file) === prior) {
          checked.delete(file);
          if (checked.size >= 512) checked.delete(checked.keys().next().value!);
          checked.set(file, { stamp, result });
        }
        return result === true;
      }
    }

    try {
      const found = new Set<string>();
      for (const name of new Set(names)) {
        if (stopped()) break;
        const file = bakedFramePath(projectDir, name);
        if (file && (await present(file, name).catch(() => false))) found.add(name);
      }
      return stopped() ? [] : names.filter((name) => found.has(name));
    } finally {
      release?.();
      active.delete(scan);
      waiting?.(true);
      waiting = undefined;
    }
  };
}

export const cachedFrames = frameScanner();

/** Which of `names` (without `.rgba.z`) are kept, for a baker that skips frames it has already. */
export function keptFrames(projectDir: string, names: string[], kind: BakedKind = 'engine'): string[] {
  return names.filter((n) => {
    const f = bakedFramePath(projectDir, `${n}.rgba.z`, kind);
    return !!f && fs.existsSync(f);
  });
}

const letGo = new Map<string, number>();
/** When the preview's frame used last of those let go for room had been used (ms), if any was in this process: the
 * native stage fills no more of a film whose own frames have begun to go (engine/src/frame_cache/disk.rs `crowded`). */
export const bakedLetGo = (projectDir: string): number | undefined => letGo.get(projectDir);

/** Keeps a baked frame: written beside its name and renamed onto it, so a reader never finds half a file; then the
 * folder is kept within `budget` (the preview's bake budget; at most a tab's in a browser). Returns true only if the frame survived pruning, false when
 * the volume has no room to spare for it. */
export function putBakedFrame(projectDir: string, name: string, bytes: Uint8Array, inTab = false, kind: BakedKind = 'engine'): boolean {
  const file = bakedFramePath(projectDir, name, kind);
  if (!file) throw new Error(`not a baked frame's name: ${name}`);
  if (!bytes.length || bytes.length > MOST) throw new Error(`a baked frame of ${bytes.length} bytes`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!inTab && !leavesRoom(path.dirname(file), bytes.length)) return false;
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.part`;
  let renamed = false;
  try {
    fs.writeFileSync(tmp, bytes);
    try {
      fs.renameSync(tmp, file);
      renamed = true;
    } catch (e) {
      // A Windows reader can prevent replacement. A damaged frame also has the right name.
      if (fs.statSync(file, { throwIfNoEntry: false })?.size !== bytes.length || !fs.readFileSync(file).equals(bytes)) throw e;
      usedBakedFrame(file);
    }
  } finally {
    if (!renamed) fs.rmSync(tmp, { force: true });
  }
  sizes.get(path.dirname(file))?.delete(name);
  const out = path.join(projectDir, 'out');
  const as = kind === 'engine' ? 'baked' : 'pages';
  const pruned = pruneBakedFrames(projectDir, within(out, as, budgetOf(kind, inTab)), kind);
  noteHeld(out, as, pruned.bytes);
  if (kind === 'engine' && pruned.newest !== undefined) letGo.set(projectDir, Math.max(pruned.newest, letGo.get(projectDir) ?? 0));
  return fs.existsSync(file);
}

/** A baked frame was read: its time is now, so the frames used longest ago go first past the budget. */
export function usedBakedFrame(file: string): void {
  const now = new Date();
  try {
    fs.utimesSync(file, now, now);
  } catch {
    // gone since it was read: nothing to keep
  }
}

/** What each frame weighs, by its folder and name. A frame is written whole under a name made of what it shows, so its
 * size is asked of the disk once: asking it of every file after every write took longer than a frame lasts with 1500 of
 * them on Windows (#3244). */
const sizes = new Map<string, Map<string, number>>();
/** This near its budget a folder's files are all asked again, as one may have been changed in place. */
const NEAR = 16 * MIB;

/** Removes the frames used longest ago until their folder is within `budget`, then to a fifth under it, and the
 * frames left on their way by a writer that stopped. */
export function pruneBakedFrames(projectDir: string, budget: number, kind: BakedKind = 'engine'): { bytes: number; removed: number; newest?: number } {
  const dir = path.join(projectDir, FOLDER[kind]);
  const known = sizes.get(dir);
  sizes.delete(dir);
  if (!fs.existsSync(dir)) return { bytes: 0, removed: 0 };
  const names = fs.readdirSync(dir);
  const old = Date.now() - PART_AGE;
  for (const n of names.filter((n) => PART.test(n))) {
    const f = path.join(dir, n);
    const st = fs.statSync(f, { throwIfNoEntry: false });
    if (st && st.mtimeMs < old) fs.rmSync(f, { force: true });
  }
  const frames = names.filter((n) => NAME.test(n));
  // which other processes added or removed is in the names
  const held = new Map<string, number>();
  let total = 0;
  for (const n of frames) {
    const size = known?.get(n) ?? fs.statSync(path.join(dir, n), { throwIfNoEntry: false })?.size;
    if (size === undefined) continue;
    held.set(n, size);
    total += size;
  }
  if (total <= budget - NEAR) {
    sizes.set(dir, held);
    return { bytes: total, removed: 0 };
  }
  const files = frames
    .flatMap((n) => {
      const st = fs.statSync(path.join(dir, n), { throwIfNoEntry: false });
      return st ? [{ file: path.join(dir, n), size: st.size, time: st.mtimeMs }] : [];
    })
    .sort((a, b) => a.time - b.time);
  let bytes = files.reduce((n, f) => n + f.size, 0);
  let removed = 0;
  let newest: number | undefined;
  if (bytes <= budget) return { bytes, removed };
  for (const f of files) {
    if (bytes <= budget * LOW_WATER) break;
    fs.rmSync(f.file, { force: true });
    bytes -= f.size;
    removed++;
    newest = f.time;
  }
  return { bytes, removed, newest };
}

// The folders whose files a frame names without holding them: clips and pictures, faces, `<Html>` pages' sites
const NAMED = ['media', 'fonts', 'sites'];
let stamped: { dir: string; at: number; stamp: string } | null = null;

/** Says each file under `rel` in the project: its path, size and time. */
function sayFiles(projectDir: string, rel: string, say: (line: string) => void) {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(projectDir, rel)).sort();
  } catch {
    return;
  }
  for (const n of names) {
    if (n.startsWith('.') || n === 'node_modules') continue;
    const r = path.join(rel, n);
    const st = fs.statSync(path.join(projectDir, r), { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) sayFiles(projectDir, r, say);
    else say(`${r}\0${st.size}\0${Math.round(st.mtimeMs)}\n`);
  }
}

function hashed(all: (say: (line: string) => void) => void): string {
  const h = crypto.createHash('sha256');
  all((line) => h.update(line));
  return h.digest('hex').slice(0, 32);
}

/** The project's files as a baked frame's key takes them: a hash of every file a frame can name (its path, size and
 * time), so a clip replaced under the same name bakes its frames again. Worked out at most once a second. */
export function bakedStamp(projectDir: string): string {
  if (stamped?.dir === projectDir && Date.now() - stamped.at < 1000) return stamped.stamp;
  const stamp = hashed((say) => NAMED.forEach((d) => sayFiles(projectDir, d, say)));
  stamped = { dir: projectDir, at: Date.now(), stamp };
  return stamp;
}

/** The same for a composition that names `files` (paths relative to the project): each with a version of its own, so
 * one replaced leaves the frames that do not show it, and `stamp` for the fonts and sites, which any frame may use. A
 * file in `media/` it does not name is in neither. Worked out anew each time: a stage asks as one of them changes, and
 * a file copied in slowly changes several times within a second. */
export function namedStamp(projectDir: string, files: string[]): { stamp: string; files: Record<string, string> } {
  const root = path.resolve(projectDir) + path.sep;
  const versions: Record<string, string> = {};
  for (const f of new Set(files)) {
    const abs = path.resolve(projectDir, f);
    // a name outside the project is no file of its own
    if (!abs.startsWith(root)) continue;
    const st = fs.statSync(abs, { throwIfNoEntry: false });
    // a folder named, or a numbered sequence's pattern (`{n}`, `%04d`, `*`), is walked whole
    const folder = st?.isDirectory() ? abs : !st && /[{}%*]/.test(f) ? path.dirname(abs) : null;
    versions[f] = folder
      ? hashed((say) => sayFiles(projectDir, path.relative(projectDir, folder), say))
      : st
        ? `${st.size}-${Math.round(st.mtimeMs)}`
        : 'missing';
  }
  return { stamp: hashed((say) => NAMED.filter((d) => d !== 'media').forEach((d) => sayFiles(projectDir, d, say))), files: versions };
}
