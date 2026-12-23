// A file an operation replaces, kept aside until its commit lands (#2046): a hard link to its old body beside it, named
// as a temporary file (core/atomic-temp.ts), so putting it back after a failed commit is a rename and needs no new space
// on a disk that is already full (formal/sync/CrashWrite.tla PutBack). Where the system makes no hard link (FAT,
// some network shares), its body is kept in memory instead, and putting it back writes it.
import fs from 'node:fs';
import { renameWhenFree, tempBeside, writeFileAtomic } from './write-atomic.ts';

/** What a file was before an operation's first write of it: kept aside, in memory, or none (it did not exist). */
export type Before = { aside: string | null; body: Buffer | null };

/** Keeps the file as it is now, before it is replaced. */
export function setAside(file: string): Before {
  const aside = tempBeside(file);
  try {
    fs.linkSync(file, aside);
    return { aside, body: null };
  } catch {
    // no file yet, or no hard links here: its body, or nothing
  }
  try {
    return { aside: null, body: fs.readFileSync(file) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { aside: null, body: null };
    throw e;
  }
}

/** Puts the file back as it was: the one kept aside renamed over it, its body written, or the file removed. */
export function putAsideBack(file: string, b: Before) {
  if (b.aside) {
    // Windows refuses it for a moment while another process has the file open, as it does the write's own rename
    renameWhenFree(b.aside, file);
    b.aside = null;
  } else if (b.body) writeFileAtomic(file, b.body);
  else fs.rmSync(file, { force: true });
}

/** Lets go of what was kept aside, once the commit landed or the file is put back another way. */
export function dropAside(b: Before) {
  if (!b.aside) return;
  try {
    fs.rmSync(b.aside, { force: true });
  } catch {
    // left to the sweep (ops/history-files.ts sweepTemps) once this process is gone
  }
  b.aside = null;
}

/** What a file holds now; null when there is none. */
export const readOrNull = (file: string): Buffer | null => {
  try {
    return fs.readFileSync(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
};

/** A file an operation was about to replace holds what the operation did not read and the history does not have. */
export class ChangedMeanwhile extends Error {
  readonly file: string;
  constructor(file: string) {
    super(`${file} changed while it was being edited`);
    this.file = file;
  }
}

/** An operation to run in history.around, which runs it again when a file changed under it: then on its input as it was
 * asked, not as the first run left it. */
export function asAsked<I, T>(input: I, run: (input: I) => T): () => T {
  const again = structuredClone(input);
  let runs = 0;
  return () => run(runs++ ? again : input);
}
