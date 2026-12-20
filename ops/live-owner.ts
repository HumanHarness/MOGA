// A native host is the sole sender for its folder and its kept record. SQLite's
// reserved lock lasts until close or process death, including SIGKILL. Never
// unlink or steal a "stale" file: a suspended process may still hold its inode.
// No rows, journal or clock. Browser tabs have no shared native file system.
import { home } from './projects.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Agreed, CopyRecord } from './live-options.ts';

export class SyncBusy extends Error {
  constructor() {
    super('Another process is already syncing this project');
  }
}

export function ownCopy(file: string) {
  if (typeof process === 'undefined' || !process.getBuiltinModule) return () => {};
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
  } catch (e) {
    db.close();
    if (e instanceof Error && 'errcode' in e && e.errcode === 5) throw new SyncBusy();
    throw e;
  }
  return () => db.close();
}

export function readCopy(file: string): CopyRecord | null {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8')) as CopyRecord;
    return typeof c.id === 'string' && typeof c.seq === 'number' ? c : null;
  } catch {
    return null;
  }
}

export function readAgreed(file: string): (Agreed & { through?: string | null }) | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Agreed & { through?: string | null };
  } catch {
    return null;
  }
}

export const syncDir = () => path.join(home(), 'sync');
export const roomsFile = () => path.join(syncDir(), 'rooms.json');
export const agreedFile = (room: string) => path.join(syncDir(), `${room}.json`);
/** Who this computer's copy is to the room (live-copy.ts CopyRecord), kept apart from what it agreed: written before each
 * change goes out, where the agreed files are written a moment after they change. */
export const copyFile = (room: string) => path.join(syncDir(), `${room}.copy.json`);
export const forgetAgreed = (room: string) => {
  fs.rmSync(agreedFile(room), { force: true });
  fs.rmSync(copyFile(room), { force: true });
};

export function copyRecord(room: string, keep: (file: string, text: string) => Promise<void>, closed: () => boolean, baseline: () => Agreed | null) {
  const file = copyFile(room);
  return {
    copy: readCopy(file),
    keep: async (c: CopyRecord) => {
      if (closed()) throw new SyncBusy();
      fs.mkdirSync(syncDir(), { recursive: true });
      // On the very first join the delayed agreement may not exist yet.
      // Without a base a restart would treat the run's disk as its baseline.
      if (c.active && !fs.existsSync(agreedFile(room))) {
        const base = baseline();
        if (!base) throw new Error('No agreement for this chat lease');
        await keep(agreedFile(room), JSON.stringify(base));
        if (closed()) throw new SyncBusy();
      }
      await keep(file, JSON.stringify(c));
    },
  };
}
