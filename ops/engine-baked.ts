// The engine preview's baked frames (docs/decisions/web.md section 7): a frame the preview could not draw in time,
// read back once, kept losslessly as MOG2 (engine/src/baked.rs) under its key (the engine's `key`, an XXH3-128 of
// everything it draws and the project's files), and shown from there the next time it plays. They live in
// out/baked/engine/, this computer's cache (in OPFS on the web), kept to the preview's bake budget: past it, the
// frames used (written or read) longest ago go first. The preview, and the desktop's native stage (the engine's frame
// cache, engine/src/frame_cache/disk.rs), read them as files (/baked/engine/<key>.rgba.z) and write them here (PUT);
// `bakedStamp` is the word for the project's files that every key includes.
//
// The frames `<Html>` pages gave are kept the same way in out/baked/pages/ (kind `pages`), named by the engine
// (engine/src/outside/mod.rs `frame_name`), as the desktop's engine keeps them itself (cache.rs): one store, wherever
// the page was drawn. Their budget is PAGE_FRAME_BUDGET.
import fs from 'node:fs';
import path from 'node:path';
import { xxh128 } from './frame-decode.ts';
import crypto from 'node:crypto';
import { bakeBudget, noteHeld, PAGE_FRAME_BUDGET, TAB_BUDGET, within } from './disk-budget.ts';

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

// A cancelled HTTP call can still be reading. Bound work across windows and abandoned loads.
// Only remember metadata for two windows of frames. Playback checks the pixels on decode.
const checked = new Map<string, string>();
let scans = 0;
async function present(file: string, name: string) {
  const stat = await fs.promises.lstat(file, { bigint: true });
  if (!stat.isFile() || stat.size <= 36n || stat.size > MOST) return false;
  const stamp = [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
  if (checked.get(file) === stamp) return true;
  const bytes = await fs.promises.readFile(file);
  if (BigInt(bytes.length) !== stat.size || bytes.toString('latin1', 0, 4) !== 'MOG2') return false;
  const hash = (await xxh128())([Buffer.from(name), bytes.subarray(20)]);
  if (!bytes.subarray(4, 20).equals(hash)) return false;
  if (checked.size >= 512) checked.delete(checked.keys().next().value!);
  checked.set(file, stamp);
  return true;
}

export async function cachedFrames(projectDir: string, names: string[]): Promise<string[]> {
  if (names.length > 256) throw new Error('Too many frame names');
  if (scans >= 2) return [];
  scans++;
  try {
    const found = new Set<string>();
    for (const name of new Set(names)) {
      const file = bakedFramePath(projectDir, name);
      if (file && (await present(file, name).catch(() => false))) found.add(name);
    }
    return names.filter((name) => found.has(name));
  } finally {
    scans--;
  }
}

/** Which of `names` (without `.rgba.z`) are kept, for a baker that skips frames it has already. */
export function keptFrames(projectDir: string, names: string[], kind: BakedKind = 'engine'): string[] {
  return names.filter((n) => {
    const f = bakedFramePath(projectDir, `${n}.rgba.z`, kind);
    return !!f && fs.existsSync(f);
  });
}

/** Keeps a baked frame: written beside its name and renamed onto it, so a reader never finds half a file; then the
 * folder is kept within `budget` (the preview's bake budget; at most a tab's in a browser). */
export function putBakedFrame(projectDir: string, name: string, bytes: Uint8Array, inTab = false, kind: BakedKind = 'engine'): void {
  const file = bakedFramePath(projectDir, name, kind);
  if (!file) throw new Error(`not a baked frame's name: ${name}`);
  if (!bytes.length || bytes.length > MOST) throw new Error(`a baked frame of ${bytes.length} bytes`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.part`;
  fs.writeFileSync(tmp, bytes);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    // a name is a key of everything the frame draws, so a file kept under it already is this frame: on Windows it
    // cannot be renamed onto while a reader holds it open, and needs no replacing
    if (!fs.existsSync(file)) throw e;
    usedBakedFrame(file);
  }
  const out = path.join(projectDir, 'out');
  const as = kind === 'engine' ? 'baked' : 'pages';
  noteHeld(out, as, pruneBakedFrames(projectDir, within(out, as, budgetOf(kind, inTab)), kind).bytes);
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

/** Removes the frames used longest ago until their folder is within `budget`, then to a fifth under it, and the
 * frames left on their way by a writer that stopped. */
export function pruneBakedFrames(projectDir: string, budget: number, kind: BakedKind = 'engine'): { bytes: number; removed: number } {
  const dir = path.join(projectDir, FOLDER[kind]);
  if (!fs.existsSync(dir)) return { bytes: 0, removed: 0 };
  const names = fs.readdirSync(dir);
  const old = Date.now() - PART_AGE;
  for (const n of names.filter((n) => PART.test(n))) {
    const f = path.join(dir, n);
    const st = fs.statSync(f, { throwIfNoEntry: false });
    if (st && st.mtimeMs < old) fs.rmSync(f, { force: true });
  }
  const files = names
    .filter((n) => NAME.test(n))
    .flatMap((n) => {
      const st = fs.statSync(path.join(dir, n), { throwIfNoEntry: false });
      return st ? [{ file: path.join(dir, n), size: st.size, time: st.mtimeMs }] : [];
    })
    .sort((a, b) => a.time - b.time);
  let bytes = files.reduce((n, f) => n + f.size, 0);
  let removed = 0;
  if (bytes <= budget) return { bytes, removed };
  for (const f of files) {
    if (bytes <= budget * LOW_WATER) break;
    fs.rmSync(f.file, { force: true });
    bytes -= f.size;
    removed++;
  }
  return { bytes, removed };
}

// The folders whose files a frame names without holding them: clips and pictures, faces, `<Html>` pages' sites
const NAMED = ['media', 'fonts', 'sites'];
let stamped: { dir: string; asked: string | null; at: number; stamp: string } | null = null;

/** The project's files as a baked frame's key takes them: a hash of every file a frame can name (its path, size and
 * time), so a clip replaced under the same name bakes its frames again. With `files` (the paths a composition names,
 * relative to the project), media is only those: a clip it does not use, added or replaced, leaves its frames as they
 * were; fonts and sites are walked whole either way. Worked out at most once a second for the same ask. */
export function bakedStamp(projectDir: string, files?: string[]): string {
  const asked = files ? [...new Set(files)].sort().join('\n') : null;
  // only the whole walk is kept for a second: a stage asks for the files it names each time one of them changes, and a
  // file copied in slowly changes several times within a second, the last of which a kept stamp would not see
  if (asked === null && stamped && stamped.dir === projectDir && stamped.asked === null && Date.now() - stamped.at < 1000) return stamped.stamp;
  const h = crypto.createHash('sha256');
  const walk = (rel: string) => {
    const abs = path.join(projectDir, rel);
    let names: string[];
    try {
      names = fs.readdirSync(abs).sort();
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith('.') || n === 'node_modules') continue;
      const r = path.join(rel, n);
      const st = fs.statSync(path.join(projectDir, r), { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) walk(r);
      else h.update(`${r}\0${st.size}\0${Math.round(st.mtimeMs)}\n`);
    }
  };
  if (asked !== null) {
    h.update('named\n');
    const root = path.resolve(projectDir) + path.sep;
    for (const f of asked.split('\n').filter(Boolean)) {
      const abs = path.resolve(projectDir, f);
      // a name outside the project is no file of its own
      if (!abs.startsWith(root)) continue;
      const st = fs.statSync(abs, { throwIfNoEntry: false });
      // a folder named, or a numbered sequence's pattern (`{n}`, `%04d`, `*`), is walked whole
      if (st?.isDirectory()) walk(path.relative(projectDir, abs));
      else if (!st && /[{}%*]/.test(f)) walk(path.relative(projectDir, path.dirname(abs)));
      else h.update(st ? `${f}\0${st.size}\0${Math.round(st.mtimeMs)}\n` : `${f}\0missing\n`);
    }
  }
  for (const d of asked === null ? NAMED : NAMED.filter((d) => d !== 'media')) walk(d);
  const stamp = h.digest('hex').slice(0, 32);
  stamped = { dir: projectDir, asked, at: Date.now(), stamp };
  return stamp;
}
