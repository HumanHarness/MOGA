// A live copy started again asks for files its last run had already put in place (ops/cloud-files.ts hereAlready): it
// looks at the file on disk first, its size and then its hash, a piece at a time, so a large file neither holds the
// event loop (nor its size in memory) while it is hashed nor fails to be read (a whole-file read stops at 2 GiB, and was fetched again).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { hashRead, hereAlready, written, type ManifestFile } from '../ops/cloud-files.ts';
import { fingerprint, newAccountKey, saveDeviceKey } from '../ops/seal.ts';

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
  assert.equal(got, true, 'the bytes in place are known to be the ones asked for');
  for (const m of whole) assert.equal(m.mock.callCount(), 0, 'the file was read whole');
  assert.ok(turns > 0, 'the event loop waited for the whole hash');

  // other bytes of the same size, and another size: fetched
  const other = new Uint8Array(bytes);
  other[other.length - 1]! ^= 1;
  assert.equal(await hereAlready(dir, 'media/clip.mp4', describe(other)), false);
  assert.equal(await hereAlready(dir, 'media/clip.mp4', { ...describe(bytes), size: bytes.length + 1 }), false);
  assert.equal(await hereAlready(dir, 'media/none.mp4', describe(bytes)), false);
});

test('an open of a sealed project keeps no hash of its sealed files, only of moga.json, which says how they are sealed', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-written-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files: [string, ManifestFile][] = [];
  const put = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
    files.push([rel, { ...describe(Buffer.from(text)), chunks: ['sha256-' + rel] }]);
  };
  put('compositions/a.tsx', 'export default 1;\n');
  put('media/clip.mp4', 'not really a clip');
  put('moga.json', JSON.stringify({ name: 'P' }));
  // plain: every file written as the snapshot names it is known
  assert.deepEqual(Object.keys(written(dir, files)).sort(), ['compositions/a.tsx', 'media/clip.mp4', 'moga.json']);
  // sealed: the chunks the snapshot names are sealed ones; this device measures those files again
  const key = newAccountKey();
  saveDeviceKey(key);
  files.pop();
  put('moga.json', JSON.stringify({ name: 'P', e2ee: { key: fingerprint(key), salt: 'aabbccddeeff00112233445566778899' } }));
  assert.deepEqual(Object.keys(written(dir, files)), ['moga.json']);
});
