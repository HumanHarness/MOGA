// A lock one process of this computer holds by a file: a project's sync (ops/live-owner.ts), the home's one `moga serve`
// (ops/shared-serve.ts). SQLite's reserved lock lasts until it is closed or the process dies, SIGKILL included. Never
// unlink or steal a "stale" file: a suspended process may still hold its inode. No rows, journal or clock.
import fs from 'node:fs';
import path from 'node:path';

/** Takes the lock at `file` and answers how to give it up, or null while another process has it. Browser tabs share no
 * native file system, so a tab always has it. */
export function holdFile(file: string): (() => void) | null {
  if (typeof process === 'undefined' || !process.getBuiltinModule) return () => {};
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
  } catch (e) {
    db.close();
    if (e instanceof Error && 'errcode' in e && e.errcode === 5) return null;
    throw e;
  }
  return () => db.close();
}
