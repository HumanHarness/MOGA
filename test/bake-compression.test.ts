import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import { checksum, encodeFrame, readFrame } from '../ops/preview-rgba.ts';

test('one randomly addressed RGBA frame preserves every byte, including alpha, alongside legacy files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-codec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const width = 71,
    height = 59;
  const pixels = randomBytes(width * height * 4 + 1).subarray(1); // unaligned capture
  const original = Buffer.from(pixels);
  const flat = Buffer.alloc(pixels.length, 103);
  const inputs = [pixels, flat, pixels, pixels];
  const files = inputs.map((_, i) => path.join(dir, i + '.rgba.z'));
  // written before MOG2: a SHA-256, then plain Zstandard (0) or MUP1 (3: each pixel less the one above, whole frame)
  const legacy = zlib.zstdCompressSync(pixels, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 } });
  fs.writeFileSync(files[0]!, Buffer.concat([checksum(files[0]!, legacy), legacy]));
  const src = new Uint32Array(new Uint8Array(pixels).buffer);
  const delta = src.map((v, i) => (i < width ? v : (v - src[i - width]!) | 0));
  const mup1 = Buffer.alloc(8);
  mup1.writeUInt32BE(0x4d555031);
  mup1.writeUInt32LE(width, 4);
  const mup1Payload = Buffer.concat([mup1, zlib.zstdCompressSync(new Uint8Array(delta.buffer))]);
  fs.writeFileSync(files[3]!, Buffer.concat([checksum(files[3]!, mup1Payload), mup1Payload]));
  for (const i of [1, 2]) fs.writeFileSync(files[i]!, await encodeFrame(files[i]!, inputs[i]!, width));
  // MOG2: 8 chunks of rows; the flat frame stored as it is, the random one predicted from the row above
  for (const [i, flags] of [
    [1, 0],
    [2, os.endianness() === 'LE' ? 1 : 0],
  ] as const) {
    const b = fs.readFileSync(files[i]!);
    assert.equal(b.toString('latin1', 0, 4), 'MOG2');
    assert.deepEqual([b.readUInt32LE(20), b.readUInt32LE(24), b.readUInt32LE(28)], [width, flags, 8]);
  }
  assert.ok(pixels.equals(original));
  for (const i of [2, 0, 1, 2, 3]) assert.deepEqual(await readFrame(files[i]!, pixels.length), inputs[i], String(i));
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

test('a payload this version cannot decode stays on disk; one that fails its checksum is removed', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-codec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'future.rgba.z');
  const payload = Buffer.from('MUP9 a format from a later version');
  fs.writeFileSync(file, Buffer.concat([checksum(file, payload), payload]));
  assert.equal(await readFrame(file, 64 * 4), undefined);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(file));
  fs.appendFileSync(file, 'x');
  assert.equal(await readFrame(file, 64 * 4), undefined);
  // the answer does not wait for the removal, and a busy machine takes its time over it
  for (const end = Date.now() + 10_000; fs.existsSync(file) && Date.now() < end;) await new Promise((r) => setTimeout(r, 5));
  assert.equal(fs.existsSync(file), false);
});
