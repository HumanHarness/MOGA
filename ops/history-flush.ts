// What history writes, flushed to the disk before what points at it (#2046): a body before the commit that names it,
// the files a commit names and the folders that name them before the commit. A power cut then never leaves a commit
// naming a body the disk does not have (formal/sync/CrashWrite.tla CommitOnDisk, test/crash-recovery.test.ts).
import fs from 'node:fs';
import path from 'node:path';

/** Waits for the disk to have these files of a project (relative to dir) and the folders that name them (fsync), before the commit that
 * names their bodies is written: otherwise a power cut can leave a commit whose file is still the old one, or empty
 * (#2046, formal/sync/CrashWrite.tla CommitOnDisk). One fsync per file changed, one per folder whatever the number of
 * files in it. A file removed is flushed as its folder. */
export function flushFiles(dir: string, files: string[], folders: Iterable<string> = []) {
  const dirs = new Set(folders);
  for (const f of files) {
    const abs = path.join(dir, f);
    dirs.add(path.dirname(abs));
    // opened for writing, as the log is: Windows flushes a file (FlushFileBuffers) only through a handle that may
    // write it, and answers EPERM for one opened to read
    let fd: number;
    let readOnly = false;
    try {
      fd = fs.openSync(abs, 'r+');
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') continue;
      // a file this process may read but not write (made read-only by hand): flushed through a reading handle where
      // the system allows it
      if (code !== 'EACCES' && code !== 'EPERM') throw e;
      fd = fs.openSync(abs, 'r');
      readOnly = true;
    }
    try {
      fs.fsyncSync(fd);
    } catch (e) {
      // only that reading handle, only where the system refuses to flush through one (Windows): as a folder there,
      // the file stays unflushed rather than the change failing
      if (!readOnly || (e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
    } finally {
      fs.closeSync(fd);
    }
  }
  for (const d of dirs) syncFolder(d);
}
/** The folders above a project file (relative to dir), up to the project's own: a file added may have made any of
 * them, and each names the next, so a power cut keeps the file only once all are flushed. */
export function foldersAbove(dir: string, file: string): string[] {
  const out: string[] = [];
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    out.push(path.join(dir, d));
    if (d === '.' || d === '/' || d === '') return out;
  }
}
/** fsync of a folder, which makes a rename or a removal in it last. Windows (and the browser's in-memory files) cannot
 * open a folder to flush it (EISDIR, EPERM): there NTFS journals the rename itself, and there is no disk to flush. */
export function syncFolder(dir: string) {
  let fd: number;
  try {
    fd = fs.openSync(dir, 'r');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EISDIR' || code === 'EPERM' || code === 'ENOENT') return;
    throw e;
  }
  try {
    fs.fsyncSync(fd);
  } catch (e) {
    // a folder some systems open but do not flush (Windows answers EPERM, memfs EBADF/EINVAL)
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EINVAL' && code !== 'EBADF') throw e;
  } finally {
    fs.closeSync(fd);
  }
}
/** Writes a file and waits for the disk to have it (fsync), before anything that points at it is written. */
export function writeDurable(file: string, b: Buffer) {
  const fd = fs.openSync(file, 'w');
  try {
    fs.writeSync(fd, b);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
