// A multi-file undo or redo can lose its process between renames. Keep the recovery
// record on this device, outside the project, so opening someone else's project never
// imports an instruction to write files. The complete history line is the commit point.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Commit } from '../core/history.ts';
import { ChangedOnDisk } from './disk-guard.ts';
import { stamp } from './memo.ts';
import { renameWhenFree, whenFree } from './write-atomic.ts';

export type Write = { file: string; text: string | Buffer | null };
type Target = { file: string; before: string | null; after: string | null };
type Pending = { base: string; token: string; targets: Target[] };
type Head = () => Commit | null;
const digest = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex');
export const journal = (dir: string) => path.join(process.env.MOGA_HOME || path.join(os.homedir(), '.moga'), 'undo', digest(fs.realpathSync(dir)) + '.json');
const temp = (abs: string, token: string, index: number) => path.join(path.dirname(abs), '.' + token + '-' + index + '.moga-tmp');
const actual = (abs: string) => (fs.existsSync(abs) ? digest(fs.readFileSync(abs)) : null);

export function hasPending(dir: string) {
  return fs.existsSync(dir) && fs.existsSync(journal(dir));
}

// A folder may have become a link while the application was down.
function local(dir: string, file: string) {
  let abs = dir;
  for (const part of file.split('/')) {
    if (!part || part === '.' || part === '..' || /[\\:\0]/.test(part)) throw new Error('Invalid undo path');
    abs = path.join(abs, part);
    if (fs.lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink()) throw new ChangedOnDisk(abs, dir);
  }
  return abs;
}

function publish(file: string, data: unknown) {
  const next = file + '.tmp';
  fs.rmSync(next, { force: true });
  fs.writeFileSync(next, JSON.stringify(data), { flag: 'wx', flush: true });
  renameWhenFree(next, file);
}

/** Under the project lock, before live sync or a new operation sees the files. */
export function recoverPlan(dir: string, head: Head) {
  const record = journal(dir);
  if (!fs.existsSync(record)) return;
  const { base, token, targets } = JSON.parse(fs.readFileSync(record, 'utf8')) as Pending;
  if (!/^[a-f0-9]{16}$/.test(token)) throw new Error('Invalid undo record');
  const active = record + '.active';
  const files = targets.map(({ file, before, after }, i) => {
    const abs = local(dir, file);
    const tmp = temp(abs, token, i);
    return { abs, tmp, restore: tmp + '.restore.moga-tmp', before, after };
  });
  if (fs.existsSync(active) && head()?.id === base) {
    // A replacement consumes its staging file. A deletion moves the old bytes into it.
    // The recorded stamp also protects an editor replacing a file with identical bytes.
    const staged = JSON.parse(fs.readFileSync(active, 'utf8')) as string[];
    for (const [i, { abs, tmp, restore, before, after }] of files.entries()) {
      // looked at again before each try: who held the file open may have written it, and that stays
      const applied = () => (after === null ? fs.existsSync(tmp) : !fs.existsSync(tmp) && stamp(abs) === staged[i]) && actual(abs) === after;
      if (!applied()) continue;
      if (before === null)
        whenFree(() => {
          if (applied()) fs.rmSync(abs);
        });
      else {
        const bytes = fs.readFileSync(local(dir, 'history/objects/' + before));
        if (digest(bytes) !== before) throw new Error('Damaged undo object for ' + abs);
        fs.rmSync(restore, { force: true });
        fs.writeFileSync(restore, bytes, { flag: 'wx', flush: true });
        whenFree(() => {
          if (applied()) fs.renameSync(restore, abs);
        });
      }
    }
  }
  // If recovery itself stops during cleanup, no unconsumed staging file can
  // be mistaken on the next start for one that replaced the user's file.
  fs.rmSync(active, { force: true });
  for (const { tmp, restore } of files) {
    fs.rmSync(tmp, { force: true });
    fs.rmSync(restore, { force: true });
  }
  fs.rmSync(record);
}

export function applyPlan(dir: string, head: Head, plan: Write[], commit: () => Commit): Commit {
  const { id: base, tree } = head()!;
  const token = crypto.randomBytes(8).toString('hex');
  const writes = plan.map(({ file, text }, index) => {
    const abs = local(dir, file);
    return { abs, tmp: temp(abs, token, index), text, file, before: tree[file] ?? null };
  });
  const record = writes.length > 1 ? journal(dir) : null;
  if (record) {
    const targets = writes.map(({ file, text, before }) => ({ file, before, after: text === null ? null : digest(text) }));
    fs.mkdirSync(path.dirname(record), { recursive: true });
    publish(record, { base, token, targets } satisfies Pending);
  }
  try {
    for (const { abs, tmp, text } of writes) {
      if (text === null) continue;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(tmp, text, { flag: 'wx' });
    }
    if (record)
      publish(
        record + '.active',
        writes.map(({ tmp }) => stamp(tmp)),
      );
    for (const { abs, tmp, before, text } of writes) {
      // looked at again before each try: who held the file open may have written it
      whenFree(() => {
        if (actual(abs) !== before) throw new ChangedOnDisk(abs, dir);
        if (text !== null) fs.renameSync(tmp, abs);
        else if (record) fs.renameSync(abs, tmp);
        else fs.rmSync(abs);
      });
    }
    return commit();
  } finally {
    if (record) recoverPlan(dir, head);
    else fs.rmSync(writes[0].tmp, { force: true });
  }
}
