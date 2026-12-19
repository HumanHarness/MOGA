// Values read from files and kept until one of the files changes. MOGA reads its documents fresh on every operation
// (a person or an agent edits them by hand), but parsing the same unchanged TASTE.md, style package or token file
// dozens of times per call was most of what a call cost. A stat is cheap: a value is reused while every file it came
// from has the same observation. A file that is missing counts as one more state.
// Cached values are shared: never change one in place (copy it first).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** What a file is now, for telling whether it changed: size, modification time in ns and inode, or "-" when missing. */
export function stamp(file: string): string {
  const s = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return s ? `${s.size}:${s.mtimeNs}:${s.ino}` : '-';
}

// Two writes in one filesystem clock tick can share even ctimeNs. Check recent files by content
// and check once more after the tick, so an edit just before the clock advanced is still noticed.
// Keep the ordinary stat-only path for settled files and bound reads of footage to a small file.
export type Observation = { stat: string; key: string; settled: boolean };
export function observe(file: string, previous?: Observation): Observation {
  const s = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  if (!s) return { stat: '-', key: '-', settled: true };
  const stat = `${s.size}:${s.mtimeNs}:${s.ctimeNs}:${s.ino}`;
  const same = previous?.stat === stat;
  if (same && previous.settled) return previous;
  // Whole-second timestamps need a full second. For finer clocks cover two 60 Hz ticks.
  const windowMs = s.ctimeNs % 1_000_000_000n === 0n ? 1000 : 34;
  const settled = Date.now() - Number(s.ctimeMs) > windowMs;
  if ((same || !settled) && s.isFile() && s.size <= 2n * 1024n * 1024n) {
    try {
      return { stat, key: stat + ':' + createHash('sha256').update(fs.readFileSync(file)).digest('hex'), settled };
    } catch {
      // It may have disappeared or become unreadable between stat and open.
      return { stat, key: stat, settled: false };
    }
  }
  return { stat, key: stat, settled: true };
}

/** MOGA_FREEZE_MEMO=1 freezes every kept value, so a caller that changes one in place throws (tests and audits). */
const FREEZE = process.env.MOGA_FREEZE_MEMO === '1';
export function kept<T>(v: T): T {
  if (FREEZE && v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) kept(x);
  }
  return v;
}

type Entry = { sig: string; files: Map<string, Observation>; value: unknown };
const CACHES: Map<string, Entry>[] = [];

/** A cache of values computed from files: `get(key, files, compute)` returns the kept value while none of `files`
 * changed, else computes it again. `files` may be a function, for when which files count is itself read from disk.
 * A computation may write one of its own files (reading a project brings an old file up to date, ops/project.ts get):
 * then it runs once more on the files as they are now, so the value is kept under what they are and the next call
 * reuses it, instead of every caller after the first getting a value of its own. */
export function fileMemo<T>(): (key: string, files: string[] | (() => string[]), compute: () => T) => T {
  const cache = new Map<string, Entry>();
  CACHES.push(cache);
  const list = (files: string[] | (() => string[])) => (typeof files === 'function' ? files() : files);
  const snapshot = (paths: string[], was?: Map<string, Observation>) => {
    const files = new Map(paths.map((f) => [f, observe(f, was?.get(f))]));
    return { files, sig: paths.map((f) => f + '=' + files.get(f)!.key).join('\n') };
  };
  return (key, files, compute) => {
    const hit = cache.get(key);
    const before = snapshot(list(files), hit?.files);
    if (hit && hit.sig === before.sig) {
      hit.files = before.files;
      return hit.value as T;
    }
    let value = compute();
    const after = snapshot(list(files), before.files);
    if (after.sig !== before.sig) value = compute();
    cache.set(key, { ...after, value: kept(value) });
    return value;
  };
}

/** Forget every value read from a file in `dir`: its project was closed (ops/projects.ts onClosed), or was a temporary
 * one. Values are kept for as long as a process runs, so without this each project opened once stays in memory: its
 * history log, compiled compositions and tokens. */
export function forgetMemos(dir: string): void {
  const inside = path.resolve(dir) + path.sep;
  for (const c of CACHES) for (const [k, e] of c) if ([...e.files.keys()].some((f) => path.resolve(f).startsWith(inside))) c.delete(k);
}

/** How many values are kept now, over every cache: what a project closed must not leave behind (tests count it). */
export const memoEntries = (): number => CACHES.reduce((n, c) => n + c.size, 0);

/** Forget every kept value (tests that rewrite a file within the same instant). */
export function clearMemos(): void {
  for (const c of CACHES) c.clear();
}
