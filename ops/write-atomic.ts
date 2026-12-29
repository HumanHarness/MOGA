// A small JSON file in the MOGA home (projects.json, settings.json, providers.json, …) is read by every MOGA process at
// once: the Studio's server, the CLI, each agent's MCP server. Written in place, a reader can come in between the
// truncate and the write and find half a file. Written beside it and renamed over it, a reader sees the old file or
// the new one, never a part. A project's own files are written the same way (ops/project.ts writeJSON, the TSX edits).
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';

/** Who hears each file written here, by its path: a file replaced by a rename is one Linux's recursive fs.watch stops
 * reporting (Node before 26), so live sync, following a conversation as it is saved, and the Studio's /api/events hear
 * it here (ops/live-sync.ts writes, server/http.ts). */
export const atomicWrites = new Set<(file: string) => void>();

/** The file a body was flushed as, read from its temporary file at that fsync: the rename keeps all three, so a file
 * whose lstat still has them is that flushed file, and one rewritten in place since (an editor saving, an agent's Edit
 * tool) has another mtime though it holds the same bytes. */
export type Landed = { ino: number; size: number; mtimeMs: number };

/** Called with a file's new body once it is whole and flushed beside the file and before it replaces it, with the file
 * it was flushed as: a change that history records keeps the body in its store first (ops/history.ts around), so a
 * full disk there leaves the file as it was (#2046). What it throws stops the write, and the file is not touched. */
export const beforeReplace = new AsyncLocalStorage<(file: string, data: string | Buffer, landed: Landed) => void>();

/** Where a body is written beside its file before it replaces it: MOGA's marker and this process's pid
 * (core/atomic-temp.ts), so a killed write's is known and swept, and nothing else is. */
export const tempBeside = (file: string) => `${file}.moga-${pid()}-${Math.random().toString(36).slice(2, 10)}.tmp`;
/** A browser tab's process is the polyfill's shim (web/vite.config.ts), which has no pid: the tab names a number of its
 * own, the same while it is open, so its temporary files still match ATOMIC_TEMP (`moga-undefined-…` did not, and was
 * taken for a project's file). Given only here, not to the shim: the history lock compares pids (ops/history-lock.ts). */
let ownPid: number | undefined;
const pid = () => (Number.isInteger(process.pid) && process.pid > 0 ? process.pid : (ownPid ??= 1 + Math.floor(Math.random() * 0x7ffffffe)));

type WriteOptions = { mode?: number; durable?: boolean };
export function writeFileAtomic(file: string, data: string | Buffer, options: WriteOptions = {}) {
  write(file, data, options);
  // a listener's timers and callbacks are not part of the change that wrote: a write they make after it ended is not
  // kept as its own (ops/history.ts around)
  beforeReplace.exit(() => {
    for (const f of atomicWrites) f(file);
  });
}
function write(file: string, data: string | Buffer, options: WriteOptions) {
  const tmp = tempBeside(file);
  try {
    fs.writeFileSync(tmp, data, options.durable ? { ...options, flush: true } : options);
    const keep = beforeReplace.getStore();
    if (keep) {
      // a change history records: the body is on the disk before the rename points the file at it, or a power cut
      // before its commit can leave the file empty with no commit naming it (formal/sync/CrashWrite.tla TempSync).
      // Opened for writing, as Windows flushes only through a handle that may write
      const fd = fs.openSync(tmp, 'r+');
      let landed: Landed;
      try {
        fs.fsyncSync(fd);
        const { ino, size, mtimeMs } = fs.fstatSync(fd);
        landed = { ino, size, mtimeMs };
      } finally {
        fs.closeSync(fd);
      }
      keep(file, data, landed);
    }
    // a refusal that lasts stops an operation with the file as it was (around puts back what it wrote before); a file
    // of the MOGA home is then written in place, and put back as it was when that write fails
    try {
      renameWhenFree(tmp, file);
    } catch (e) {
      if (options.durable || keep || !refused(e)) throw e;
      fs.rmSync(tmp, { force: true });
      inPlace(file, data, options);
    }
  } catch (e) {
    // whatever failed (a full disk part way through the body, the body's keeper, the rename), nothing is left beside
    // the file: a temporary file per failed write would fill a disk that is already full
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
/** Whether a rename was refused because another process has the file open (Windows), not for good. */
const refused = (e: unknown) => ['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '');
/** Renames a file over another, trying again for a moment while Windows refuses it because another process (an
 * editor, a scanner, an indexer) has the file open. A refusal that lasts is thrown. */
export const renameWhenFree = (from: string, to: string) => whenFree(() => fs.renameSync(from, to));
/** What a rename or a removal of a file gives, tried again for a moment while Windows refuses it (renameWhenFree). */
export function whenFree(change: () => void) {
  for (let k = 0; ; k++) {
    try {
      return change();
    } catch (e) {
      if (!refused(e) || k >= 5) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * (k + 1));
    }
  }
}
/** Writes a file in place, putting back what it held when the write fails part way (a full disk). */
function inPlace(file: string, data: string | Buffer, options: { mode?: number }) {
  let was: Buffer | null = null;
  try {
    was = fs.readFileSync(file);
  } catch {
    // none yet, or unreadable: nothing to put back
  }
  try {
    fs.writeFileSync(file, data, options);
  } catch (e) {
    try {
      if (was) fs.writeFileSync(file, was, options);
      else fs.rmSync(file, { force: true });
    } catch {
      // the disk refuses that too: the error below still says the write failed
    }
    throw e;
  }
}
