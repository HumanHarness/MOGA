import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { keepNative } from '../ops/live-owner.ts';

// A Windows scanner holds the target. Kill at the first destructive open,
// or immediately after the last refusal if the writer left the target intact.
export function killDuringSave(file: string) {
  const r = spawnSync(process.execPath, [import.meta.filename, file]);
  assert.equal(r.signal, 'SIGKILL', r.stderr.toString());
}
if (import.meta.main) {
  const file = process.argv[2]!;
  const write = fs.writeFileSync;
  let attempts = 0;
  fs.renameSync = () => {
    attempts++;
    throw Object.assign(new Error('busy'), { code: 'EPERM' });
  };
  fs.writeFileSync = (f, data, options) => {
    if (f === file) {
      fs.openSync(file, 'w');
      process.kill(process.pid, 'SIGKILL');
    }
    return write(f, data, options);
  };
  try {
    await keepNative(file, '{}');
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'EPERM' && attempts === 6) process.kill(process.pid, 'SIGKILL');
    throw e;
  }
}
