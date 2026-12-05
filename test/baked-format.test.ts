// A baked frame's bytes (runtime/baked-format.ts, WeftCut's format): what goes in comes out bit for bit, through Node's
// zstd (where frames are made) and the stage's (runtime/fzstd.js), and a frame that is not whole is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { bandRows, packFrame, readHeader, unpackFrame } from '../runtime/baked-format.ts';
import { decompress } from '../runtime/fzstd.js';

const zstd = (b: Uint8Array) =>
  new Uint8Array(zlib.zstdCompressSync(b, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1, [zlib.constants.ZSTD_c_checksumFlag]: 1 } }));
const pixels = (w: number, h: number) => {
  const a = new Uint8Array(w * h * 4);
  for (let i = 0; i < a.length; i++) a[i] = (i * 2654435761) >>> 24; // every byte value, no runs to hide a band slip
  return a;
};

test('a frame comes back bit for bit, through either zstd', () => {
  for (const [w, h] of [
    [960, 540],
    [7, 3],
    [1920, 1081],
  ]) {
    const rgba = pixels(w, h);
    const bytes = packFrame(w, h, rgba, zstd);
    const { bands } = readHeader(bytes);
    assert.equal(bands.length, Math.ceil(h / bandRows(h)));
    assert.ok(bands.length <= 8);
    assert.deepEqual(unpackFrame(bytes, (b, into) => decompress(b, into)).rgba, rgba, `${w}×${h} through fzstd`);
    assert.deepEqual(unpackFrame(bytes, (b) => new Uint8Array(zlib.zstdDecompressSync(b))).rgba, rgba, `${w}×${h} through zlib`);
  }
});

test('a frame that is cut short, padded, or carries no checksum is refused', () => {
  const bytes = packFrame(64, 64, pixels(64, 64), zstd);
  assert.throws(() => readHeader(bytes.subarray(0, bytes.length - 1)));
  assert.throws(() => readHeader(new Uint8Array([...bytes, 0])));
  const plain = packFrame(64, 64, pixels(64, 64), (b) => new Uint8Array(zlib.zstdCompressSync(b)));
  assert.throws(() => readHeader(plain), /checksum/);
  // a flipped bit in a band: zstd's own check (Node's) rejects it
  const bad = bytes.slice();
  bad[bad.length - 40] ^= 1;
  assert.throws(() => unpackFrame(bad, (b) => new Uint8Array(zlib.zstdDecompressSync(b))));
});
