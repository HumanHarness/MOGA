// A live copy started again asks for files its last run had already put in place (ops/cloud-files.ts hereAlready): it
// looks at the file on disk first, its size and then its hash, a piece at a time, so a large file neither holds the
// event loop while it is hashed nor fails to be read (a whole-file read stops at 2 GiB, and was fetched again).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { hashRead, hereAlready, type ManifestFile } from '../ops/cloud-files.ts';

const describe = (bytes: Uint8Array): ManifestFile => ({
  size: bytes.length,
  sha256: 'sha256-' + crypto.createHash('sha256').update(bytes).digest('hex'),
  chunks: [],
});

test('a file already in place is hashed a piece at a time, never read whole, and the event loop runs meanwhile', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-here-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // several times the piece read at once
  const bytes = new Uint8Array(crypto.randomBytes(4 * hashRead.bytes + 123));
  fs.mkdirSync(path.join(dir, 'media'));
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), bytes);
  const whole = [t.mock.method(fs, 'readFileSync'), t.mock.method(fs.promises, 'readFile')];
  let turns = 0;
  const tick = setInterval(() => turns++, 0);
  t.after(() => clearInterval(tick));
  const here = hereAlready(dir, 'media/clip.mp4', describe(bytes));
  assert.ok(here instanceof Promise, 'the hash is waited for, not worked out while the caller waits');
  const got = await here;
  clearInterval(tick);
  assert.ok(got && Buffer.from(got).equals(bytes), 'the bytes in place are given');
  for (const m of whole) assert.equal(m.mock.callCount(), 0, 'the file was read whole');
  assert.ok(turns > 0, 'the event loop waited for the whole hash');

  // other bytes of the same size, and another size: fetched
  const other = new Uint8Array(bytes);
  other[other.length - 1]! ^= 1;
  assert.equal(await hereAlready(dir, 'media/clip.mp4', describe(other)), null);
  assert.equal(await hereAlready(dir, 'media/clip.mp4', { ...describe(bytes), size: bytes.length + 1 }), null);
  assert.equal(await hereAlready(dir, 'media/none.mp4', describe(bytes)), null);
});
