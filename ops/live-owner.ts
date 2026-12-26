// A native host is the sole sender for its folder and its kept record, by a lock
// that lasts as long as its process (process-lock.ts).
import { logError } from '../core/log.ts';
import { holdFile } from './process-lock.ts';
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
  const release = holdFile(file);
  if (!release) throw new SyncBusy();
  return release;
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
/** Whether it is on the disk. */
async function saveAgreement(room: string, text: string, keep?: (file: string, text: string) => Promise<void>): Promise<boolean> {
  const file = agreedFile(room);
  try {
    fs.mkdirSync(syncDir(), { recursive: true });
    if (keep) await keep(file, text);
    else fs.writeFileSync(file, text);
    return true;
  } catch (e) {
    logError('sync.agreement', e);
    return false;
  }
}

/** What a copy last agreed on with its room, kept half a second after it changed; the first at once. Until that one is
 * kept, a start measures from the files as taken from the cloud (live-taken.ts), and what the room had just written here
 * would go back to it as this copy's edits. joined: the first is kept, so nothing is measured from those files now. */
export class Agreement {
  last: Agreed | null = null;
  private first = true;
  private saving: ReturnType<typeof setTimeout> | null = null;
  private save: () => Promise<boolean>;
  private joined: () => void;
  constructor(room: string, through: () => string | null, joined: () => void, keep?: (file: string, text: string) => Promise<void>) {
    this.joined = joined;
    this.save = () => {
      this.saving = null;
      return saveAgreement(room, JSON.stringify({ ...this.last, through: through() }), keep);
    };
  }
  note(a: Agreed) {
    this.last = a;
    if (this.first && a.rev) {
      this.first = false;
      this.stop();
      void this.save().then((kept) => kept && this.joined());
    } else this.saving ??= setTimeout(() => void this.save(), 500);
  }
  stop() {
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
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
