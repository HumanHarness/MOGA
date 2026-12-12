// A change made under the project's lock (history.exclusive) is safe from MOGA's other processes, but not from what
// MOGA does not run: a text editor, a sync client (iCloud, Dropbox), git checking out a branch, a script. A change
// reads a composition, works on it and writes it back; if one of those replaced the file in between, the write would
// put the old content back over theirs. So while a change runs, each project document it reads is noted with its
// stamp (size, modification time, inode), and writing one that changed since is refused: nothing is lost, and the
// change can be made again on what is there now.
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { stamp } from './memo.ts';
import { atomicWrites } from './write-atomic.ts';

const seen = new AsyncLocalStorage<{ dir: string; files: Map<string, string> }>();

/** Runs a change with its reads noted (history.exclusive does, for every change). */
export function guarded<T>(projectDir: string, fn: () => T): T {
  return seen.run({ dir: projectDir, files: new Map() }, fn);
}

/** Whether a change to this project is running here, under its lock: only then may reading a document also write it. */
export function inChange(projectDir: string): boolean {
  return seen.getStore()?.dir === projectDir;
}

/** A document the change read: its state now is what a write later must still find. */
export function noteRead(file: string): void {
  const s = seen.getStore();
  if (s && !s.files.has(file)) s.files.set(file, stamp(file));
}

export class ChangedOnDisk extends Error {
  readonly file: string;
  constructor(file: string, projectDir: string) {
    super(
      `${path.relative(projectDir, file)} changed on disk outside MOGA while this change was being made (another program, a sync or git); nothing was written. Read it again and make the change on what is there now.`,
    );
    this.file = file;
  }
}

/** Before writing or removing a document: refused when it changed since the change read it. */
export function checkWrite(file: string): void {
  const s = seen.getStore();
  const was = s?.files.get(file);
  if (s && was !== undefined && was !== stamp(file)) throw new ChangedOnDisk(file, s.dir);
}

/** After writing a document: what the change itself wrote is what it expects to find next. */
export function noteWrite(file: string): void {
  const s = seen.getStore();
  if (s) s.files.set(file, stamp(file));
  // live sync hears it here, whatever the folder's watcher reports (ops/live-stamps.ts)
  for (const f of atomicWrites) f(file);
}
