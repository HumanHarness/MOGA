// node:fs in the browser (DP9): a synchronous in-memory file system, so the operations run unchanged. Every write is
// noted, and store.ts mirrors the project's files to the origin private file system (OPFS) after each operation.
import { Volume, createFsFromVolume } from 'memfs';
import './buffer-utf8.ts';
import { routeReads } from './handles.ts';

export const vol = new Volume();
const fs = createFsFromVolume(vol) as unknown as typeof import('node:fs');
// a media file whose bytes stay in browser storage is read through its handle (handles.ts)
routeReads(fs, vol);

/** Paths written or removed since the last flush. */
export const touched = new Set<string>();
/** Paths removed or moved away since the mirror last took them: one of these that is there again may be another folder, and
 * storage still has what the first one held (store.ts mirrorPaths). */
export const wentAway = new Set<string>();
/** Told of each path written or removed, as it happens (the Studio's live updates, /api/events). */
export const written = new Set<(p: string) => void>();
/** Notes a path as written or removed: by the calls below, and for a file made straight in storage (store.ts). */
export const note = (p: unknown) => {
  if (typeof p !== 'string') return;
  touched.add(p);
  written.forEach((f) => f(p));
};
const wrap = <K extends keyof typeof fs>(name: K, paths: (args: unknown[]) => unknown[], removes = false) => {
  const f = (fs as any)[name].bind(fs);
  (fs as any)[name] = (...args: unknown[]) => {
    const r = f(...args);
    if (removes && typeof args[0] === 'string') wentAway.add(args[0]);
    paths(args).forEach(note);
    return r;
  };
};
wrap('writeFileSync', (a) => [a[0]]);
wrap('appendFileSync', (a) => [a[0]]);
// a commit history takes back is cut off the log by name (ops/history.ts write)
wrap('truncateSync', (a) => [a[0]]);
wrap('copyFileSync', (a) => [a[1]]);
wrap('cpSync', (a) => [a[1]]);
wrap('renameSync', (a) => [a[0], a[1]], true);
wrap('rmSync', (a) => [a[0]], true);
wrap('unlinkSync', (a) => [a[0]], true);

export default fs;
export const {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  statSync,
  copyFileSync,
  readdirSync,
  createReadStream,
  renameSync,
  cpSync,
  appendFileSync,
  unlinkSync,
  openSync,
  readSync,
  closeSync,
  fstatSync,
  promises,
} = fs;
export const Dirent = (fs as any).Dirent;
