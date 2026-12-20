// A native host is the sole sender for its folder and its kept record. SQLite's
// reserved lock lasts until close or process death, including SIGKILL. Never
// unlink or steal a "stale" file: a suspended process may still hold its inode.
// No rows, journal or clock. Browser tabs have no shared native file system.
import { logError } from '../core/log.ts';
import { writeFileAtomic } from './write-atomic.ts';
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

// A stopped writer must leave either complete record. In particular Windows
// rename contention cannot fall back to truncating the only active marker.
export async function keepNative(file: string, text: string) {
  writeFileAtomic(file, text, { durable: true });
  if (process.platform === 'win32') return;
  const fd = fs.openSync(path.dirname(file), 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export class DamagedCopy extends Error {
  constructor() {
    super('Sync stopped because the local copy record or its agreement could not be read. Restore the sync records before reconnecting.');
  }
}
export const blockedCopies = new Map<string, string>();
export function saveAgreement(room: string, text: string, keep?: (file: string, text: string) => Promise<void>) {
  const file = agreedFile(room);
  try {
    fs.mkdirSync(syncDir(), { recursive: true });
    if (keep) void keep(file, text).catch((e) => logError('sync.agreement', e));
    else fs.writeFileSync(file, text);
  } catch (e) {
    logError('sync.agreement', e);
  }
}

const identifier = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_-]+$/.test(s);
export function readCopy(file: string): CopyRecord | null {
  try {
    const c: CopyRecord = JSON.parse(fs.readFileSync(file, 'utf8'));
    const a = c.active;
    if (
      !identifier(c.id) ||
      !Number.isSafeInteger(c.seq) ||
      c.seq < 0 ||
      (c.ran !== undefined && (!Array.isArray(c.ran) || !c.ran.every(identifier))) ||
      (a !== undefined &&
        (!identifier(a.ask) ||
          !identifier(a.chat) ||
          !identifier(a.message) ||
          (a.historyHead !== undefined && a.historyHead !== null && !identifier(a.historyHead)) ||
          (a.filesAtEnd !== undefined && (!Array.isArray(a.filesAtEnd) || !a.filesAtEnd.every((f) => typeof f === 'string'))) ||
          !Number.isSafeInteger(a.epoch) ||
          a.epoch < 1 ||
          typeof a.since !== 'string' ||
          !Number.isFinite(Date.parse(a.since)))) ||
      (c.unsure !== undefined &&
        (!Number.isSafeInteger(c.unsure.seq) ||
          c.unsure.seq < 1 ||
          c.unsure.seq > c.seq ||
          !Array.isArray(c.unsure.changes) ||
          !c.unsure.changes.every((p) => typeof p.file === 'string' && Array.isArray(p.path))))
    )
      throw new DamagedCopy();
    return c;
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null;
    throw new DamagedCopy();
  }
}

export function readAgreed(file: string): (Agreed & { through?: string | null }) | null {
  try {
    const a: Agreed & { through?: string | null } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Number.isSafeInteger(a.rev) && a.rev >= 0 && a.files && typeof a.files === 'object' && !Array.isArray(a.files) ? a : null;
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
  blockedCopies.delete(room);
  fs.rmSync(agreedFile(room), { force: true });
  fs.rmSync(copyFile(room), { force: true });
};

export function copyRecord(
  room: string,
  keep: (file: string, text: string) => Promise<void>,
  closed: () => boolean,
  baseline: () => Agreed | null,
  agreed = readAgreed(agreedFile(room)),
) {
  const file = copyFile(room);
  const copy = readCopy(file);
  if (copy?.active && !agreed) throw new DamagedCopy();
  let hasBase = !!agreed;
  return {
    copy,
    keep: async (c: CopyRecord) => {
      if (closed()) throw new SyncBusy();
      fs.mkdirSync(syncDir(), { recursive: true });
      // On the very first join the delayed agreement may not exist yet.
      // Without a base a restart would treat the run's disk as its baseline.
      if (c.active && !hasBase) {
        const base = baseline();
        if (!base) throw new Error('No agreement for this chat lease');
        await keep(agreedFile(room), JSON.stringify(base));
        hasBase = true;
        if (closed()) throw new SyncBusy();
      }
      await keep(file, JSON.stringify(c));
    },
  };
}
