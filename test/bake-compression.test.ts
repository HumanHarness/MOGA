import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import { bakeFrameFile, feedBakeFrames, pruneBakeFrames } from '../ops/bake-frames.ts';
import { checksum, encodeFrame, readFrame } from '../ops/preview-rgba.ts';

test('one randomly addressed RGBA frame preserves every byte, including alpha, alongside legacy files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-codec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const width = 71,
    height = 59;
  const pixels = randomBytes(width * height * 4 + 1).subarray(1); // unaligned capture
  const original = Buffer.from(pixels);
  const flat = Buffer.alloc(pixels.length, 103);
  const inputs = [pixels, flat, pixels];
  const files = inputs.map((_, i) => path.join(dir, i + '.rgba.z'));
  const legacy = zlib.zstdCompressSync(pixels, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 } });
  fs.writeFileSync(files[0]!, Buffer.concat([checksum(files[0]!, legacy), legacy]));
  for (const i of [1, 2]) fs.writeFileSync(files[i]!, await encodeFrame(files[i]!, inputs[i]!, width));
  assert.equal(fs.readFileSync(files[1]!).readUInt32LE(32), 0xfd2fb528);
  if (os.endianness() === 'LE') assert.equal(fs.readFileSync(files[2]!).toString('ascii', 32, 36), 'MUP1');
  assert.ok(pixels.equals(original));
  for (const i of [2, 0, 1, 2]) assert.deepEqual(await readFrame(files[i]!, pixels.length), inputs[i]);
});

test('missing, misnamed, truncated, oversized, malformed or corrupt frames are misses', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-codec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'wanted.rgba.z');
  const pixels = randomBytes(67 * 83 * 4);
  const encoded = await encodeFrame(file, pixels, 67);
  assert.equal(await readFrame(file, pixels.length), undefined);
  const other = path.join(dir, 'other.rgba.z');
  fs.writeFileSync(other, encoded);
  assert.equal(await readFrame(other, pixels.length), undefined);
  fs.writeFileSync(file, encoded);
  assert.equal(await readFrame(file, pixels.length - 4), undefined);
  assert.equal(await readFrame(file, pixels.length - 4 * 67), undefined);
  const corrupt = Buffer.from(encoded);
  corrupt[corrupt.length - 1] ^= 1;
  for (const invalid of [corrupt, encoded.subarray(0, 27), Buffer.alloc(pixels.length * 2)]) {
    fs.writeFileSync(file, invalid);
    assert.equal(await readFrame(file, pixels.length), undefined);
  }
  for (const width of [0, 17, 0xffffffff]) {
    const payload = Buffer.from(encoded.subarray(32));
    payload.write('MUP1');
    payload.writeUInt32LE(width, 4);
    fs.writeFileSync(file, Buffer.concat([checksum(file, payload), payload]));
    assert.equal(await readFrame(file, pixels.length), undefined);
  }
});

test('a corrupt preview is recaptured by key, with actual published bytes charged to the budget', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-codec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const px = randomBytes(320 * 240 * 4);
  const file = path.join(dir, bakeFrameFile('wk', 'key'));
  fs.writeFileSync(file, 'truncated');
  const counts = { drawn: 0, reused: 0, encodes: 0 };
  let charged = 0;
  const run = () =>
    feedBakeFrames({
      dir,
      backend: 'wk',
      keys: ['key'],
      from: 7,
      size: px.length,
      previewWidth: 320,
      fresh: false,
      counts,
      stored: (n) => {
        charged += n;
      },
      capture: async (frames, got) => {
        assert.deepEqual(frames, [7]);
        await got(7, px);
      },
      told: (n) => assert.equal(n, 1),
      write: async (bytes) => {
        assert.ok(px.equals(bytes));
      },
    });
  await run();
  // A reused frame counts as recently used, so pruning drops colder frames first.
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(file, old, old);
  await run();
  assert.ok(Date.now() - fs.statSync(file).mtimeMs < 30_000);
  assert.deepEqual(counts, { drawn: 1, reused: 1, encodes: 0 });
  assert.equal(charged, fs.statSync(file).size);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)]);
  assert.deepEqual(pruneBakeFrames(dir, charged, true), { bytes: charged, removed: false });
  assert.deepEqual(pruneBakeFrames(dir, charged - 1, true), { bytes: 0, removed: true });
});
