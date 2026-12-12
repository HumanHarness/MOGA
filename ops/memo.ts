// Values read from files and kept until one of the files changes. MOGA reads its documents fresh on every operation
// (a person or an agent edits them by hand), but parsing the same unchanged TASTE.md, style package or token file
// dozens of times per call was most of what a call cost. A stat is cheap: a value is reused while every file it came
// from has the same size, modification time and inode; a file that is missing counts as one more state.
// Cached values are shared: never change one in place (copy it first).
import fs from 'node:fs';

/** What a file is now, for telling whether it changed: size, modification time in ns and inode, or "-" when missing. */
export function stamp(file: string): string {
  const s = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return s ? `${s.size}:${s.mtimeNs}:${s.ino}` : '-';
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

const CACHES: Map<string, { sig: string; value: unknown }>[] = [];

/** A cache of values computed from files: `get(key, files, compute)` returns the kept value while none of `files`
 * changed, else computes it again. `files` may be a function, for when which files count is itself read from disk. */
export function fileMemo<T>(): (key: string, files: string[] | (() => string[]), compute: () => T) => T {
  const cache = new Map<string, { sig: string; value: unknown }>();
  CACHES.push(cache);
  return (key, files, compute) => {
    const sigOf = () => (typeof files === 'function' ? files() : files).map((f) => f + '=' + stamp(f)).join('\n');
    const sig = sigOf();
    const hit = cache.get(key);
    if (hit && hit.sig === sig) return hit.value as T;
    const value = kept(compute());
    // computing may write a file back as it read it (rewrote): the value still holds for it as it is now, else the next
    // call would compute it again and hand out another value for the same document
    const now = sigOf();
    cache.set(key, { sig: now !== sig && onlyRewrote(sig, now) ? now : sig, value });
    return value;
  };
}

const rewritten = new Map<string, string>();
/** A file MOGA just wrote back holding what it read, in another form (a migrated document, a media path named by its
 * id): a value computed from it still holds. */
export function rewrote(file: string): void {
  if (rewritten.size > 1000) rewritten.clear();
  rewritten.set(file, stamp(file));
}
/** Whether the inputs changed only by what computing did: files MOGA rewrote (unchanged since), and files the value
 * now also comes from (a media path named by its id reads the media table and the file). */
function onlyRewrote(before: string, after: string): boolean {
  const was = new Map(before.split('\n').map((line) => [line.slice(0, line.lastIndexOf('=')), line] as const));
  const now = after.split('\n');
  const files = new Set(now.map((line) => line.slice(0, line.lastIndexOf('='))));
  if ([...was.keys()].some((f) => !files.has(f))) return false;
  return now.every((line) => {
    const f = line.slice(0, line.lastIndexOf('='));
    return !was.has(f) || was.get(f) === line || rewritten.get(f) === line.slice(f.length + 1);
  });
}

/** Forget every kept value (tests that rewrite a file within the same instant). */
export function clearMemos(): void {
  for (const c of CACHES) c.clear();
}
