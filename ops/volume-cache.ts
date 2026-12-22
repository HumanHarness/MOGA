// Native cache admission. SQLite serializes the decision across CLI, Host and MCP processes.
// A path registered here is a place to count bytes, never authority to delete a file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { cacheTotal, IN_USE_MS, KEEP_ORDER, MIB, type CacheKind } from './disk-limits.ts';

const folders = { footage: 'footage', baked: 'baked/engine', pages: 'baked/pages', frames: 'cache/frames', covers: 'covers', strips: 'strips' };
const native = () => typeof process !== 'undefined' && !!process.getBuiltinModule;
const open = new Map<string, DatabaseSync>();
/** This process's connection to a volume's account, kept open: a commit to the write-ahead log waits for no disk flush,
 * and closing after each one would. Flushing inside the lock made other writers give up on a busy disk. */
const database = (dev: bigint) => {
  const root = path.join(process.env.MOGA_HOME || path.join(os.homedir(), '.moga'), 'cache-volumes');
  const file = path.join(root, dev + '.sqlite');
  const kept = open.get(file);
  if (kept) {
    if (fs.existsSync(file)) return kept;
    open.delete(file);
    kept.close();
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=3000');
    try {
      db.exec('PRAGMA journal_mode=WAL');
    } catch (e) {
      // Another process is switching it. The mode belongs to the file, so this connection follows.
      if ((e as { errcode?: number }).errcode !== 5) throw e;
    }
    db.exec(`PRAGMA synchronous=NORMAL;
  CREATE TABLE IF NOT EXISTS roots(dir TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS entries(file TEXT PRIMARY KEY,root TEXT,kind INTEGER,stamp TEXT);
  CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY,pid INTEGER,tmp TEXT UNIQUE,bytes INTEGER);`);
  } catch (e) {
    db.close();
    throw e;
  }
  open.set(file, db);
  return db;
};
type Ticket = { id: string; pid: number; tmp: string; bytes: number };
function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

function account<T>(dir: string, work: (db: DatabaseSync, dev: bigint) => T) {
  const { dev } = fs.statSync(dir, { bigint: true });
  const db = database(dev);
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work(db, dev);
    db.exec('COMMIT');
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw e;
  }
}

// Count each regular file once, including live partials. Never follow links nested inside a cache.
function measure(db: DatabaseSync, dev: bigint, out: string) {
  const seen = new Set<bigint>();
  const files = new Map<string, number>();
  const totals = KEEP_ORDER.map(() => 0);
  function visit(file: string, i: number) {
    const st = fs.lstatSync(file, { throwIfNoEntry: false, bigint: true });
    if (!st || st.dev !== dev || st.isSymbolicLink() || seen.has(st.ino)) return;
    seen.add(st.ino);
    if (st.isDirectory()) {
      try {
        for (const name of fs.readdirSync(file)) visit(path.join(file, name), i);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    } else if (st.isFile()) {
      files.set(file, Number(st.size));
      totals[i]! += Number(st.size);
    }
  }
  db.prepare('INSERT OR IGNORE INTO roots VALUES (?)').run(out);
  for (const { dir } of db.prepare('SELECT dir FROM roots').all() as { dir: string }[]) {
    const st = fs.lstatSync(dir, { throwIfNoEntry: false, bigint: true });
    if (!st || st.dev !== dev || !st.isDirectory()) {
      db.prepare('DELETE FROM roots WHERE dir=?').run(dir);
      continue;
    }
    KEEP_ORDER.forEach((kind, i) => {
      const folder = path.join(dir, folders[kind]);
      if (fs.existsSync(folder) && fs.realpathSync(folder) === folder) visit(folder, i);
    });
  }
  let pending = 0;
  for (const row of db.prepare('SELECT * FROM claims').all() as Ticket[]) {
    if (!alive(row.pid)) db.prepare('DELETE FROM claims WHERE id=?').run(row.id);
    else pending += Math.max(0, row.bytes - (files.get(row.tmp) ?? 0));
  }
  const s = fs.statfsSync(out);
  // Leave one minimum cache share for project writes. Free bytes already exclude materialized partials.
  const free = s.bavail * s.bsize;
  const reserve = 256 * MIB;
  const held = totals.reduce((a, b) => a + b, 0);
  return { held, pending, totals, free, reserve, left: Math.min(cacheTotal(out) - held, free - reserve) - pending };
}
export function volumeUsage(out: string) {
  const real = fs.realpathSync(out);
  return account(real, (db, dev) => measure(db, dev, real));
}
// Only evict files that this account published, and only while the exact original entry
// is still there. Other files, including old caches, can reduce available space but never become victims.
function signature(st: fs.BigIntStats) {
  return [st.dev, st.ino, st.size, st.birthtimeNs].join('/');
}
function managed(root: string, file: string) {
  return KEEP_ORDER.findIndex((k) => k !== 'footage' && path.dirname(file) === path.join(root, folders[k]));
}
function trim(db: DatabaseSync, need: number, priority: number) {
  const now = Date.now();
  const rows = db.prepare('SELECT * FROM entries WHERE kind>=? ORDER BY kind DESC').all(priority) as {
    file: string;
    root: string;
    kind: number;
    stamp: string;
  }[];
  for (const { file, root, kind, stamp } of rows) {
    if (need <= 0) break;
    if (managed(root, file) !== kind) continue;
    const st = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (st && st.isFile() && signature(st) === stamp) {
      if (st.nlink !== 1n || now - Math.max(Number(st.mtimeMs), Number(st.atimeMs)) < IN_USE_MS || fs.realpathSync(file) !== file) continue;
      try {
        fs.unlinkSync(file);
      } catch {
        continue;
      }
      need -= Number(st.size);
    }
    db.prepare('DELETE FROM entries WHERE file=?').run(file);
  }
}
export function reserveCache(out: string, tmp: string, bytes: number, final?: string) {
  if (!native()) return (publish?: () => void) => publish?.();
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('Invalid cache reservation');
  const root = fs.realpathSync(out);
  const target = path.join(fs.realpathSync(path.dirname(tmp)), path.basename(tmp));
  const id = randomUUID();
  const file = final && path.join(fs.realpathSync(path.dirname(final)), path.basename(final));
  const kind = file ? managed(root, file) : -1;
  account(root, (db, dev) => {
    if (fs.statSync(path.dirname(target), { bigint: true }).dev !== dev || !target.startsWith(root + path.sep)) throw new Error('Cache path changed volume');
    let usage = measure(db, dev, root);
    if (bytes > usage.left && bytes + usage.pending <= cacheTotal(root)) {
      trim(db, bytes - usage.left, Math.max(0, kind));
      usage = measure(db, dev, root);
    }
    if (bytes > usage.left) throw new Error('Insufficient cache disk space');
    db.prepare('INSERT INTO claims VALUES (?,?,?,?)').run(id, process.pid, target, bytes);
  });
  return (publish?: () => void) =>
    account(root, (db) => {
      const { changes } = db.prepare('DELETE FROM claims WHERE id=?').run(id);
      if (!publish) return;
      if (!changes) throw new Error('Cache reservation has ended');
      const st = fs.lstatSync(target, { bigint: true });
      if (!st.isFile() || st.size > BigInt(bytes)) throw new Error('Unexpected cache write');
      publish();
      if (file && kind >= 0) db.prepare('INSERT OR REPLACE INTO entries VALUES (?,?,?,?)').run(file, root, kind, signature(st));
    });
}

// Variable-size decoders write to scratch. Include their real bytes in the admission check before publication.
export function admitFootage(folder: string) {
  if (native()) {
    const root = fs.realpathSync(path.dirname(folder));
    account(root, (db, dev) => {
      const usage = measure(db, dev, root);
      if (usage.left < 0) {
        trim(db, -usage.left, 0);
        if (measure(db, dev, root).left < 0) throw new Error('Insufficient cache disk space');
      }
    });
  }
}

export function volumeShare(out: string, kind: CacheKind, own: number) {
  if (!native() || !fs.existsSync(out)) return own;
  const usage = volumeUsage(out);
  const i = KEEP_ORDER.indexOf(kind);
  const ahead = usage.totals.slice(0, i).reduce((a, b) => a + b, 0);
  return Math.max(0, Math.min(own, cacheTotal(out) - ahead - usage.pending, usage.free - usage.reserve + usage.totals[i]! - usage.pending));
}
