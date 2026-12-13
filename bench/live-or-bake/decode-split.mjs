// Node's decode of baked frames, one frame after another on one thread, on the same files the engine's moga-baked
// --decode-only reads (section E): heavy node bench/live-or-bake/decode-split.mjs <dir with film.txt and frames.txt>
// Per frame:
//   readFrameMs  ops/preview-rgba.ts readFrame as the stage server calls it (since PR 1076 it decodes on a worker
//                thread, ops/frame-decode.ts), awaited before the next starts: read, hand-off, decode, hand-back
//   readMs       fs.readFileSync of the file
//   checksumMs   SHA-256 of the name and payload
//   zstdMs       zlib.zstdDecompressSync into the frame's size
//   unfilterMs   the MUP1 row predictor undone into a fresh buffer, as ops/frame-decode.ts does it
// The steps are timed inline on this thread, with the same calls as ops/frame-decode.ts decode, and the result is
// checked against readFrame's bytes for the first frame.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { quantile, round } from './projects.mjs';

const dir = path.resolve(process.argv[2]);
const [width, height] = fs.readFileSync(path.join(dir, 'film.txt'), 'utf8').trim().split(/\s+/).map(Number);
const files = fs.readFileSync(path.join(dir, 'frames.txt'), 'utf8').trim().split('\n');
const size = width * height * 4;
const { readFrame } = await import('../../ops/preview-rgba.ts');
const magic = 0x4d555031;

function steps(file) {
  const t0 = performance.now();
  const bytes = fs.readFileSync(file);
  const t1 = performance.now();
  const packed = bytes.subarray(32);
  const sum = crypto.createHash('sha256').update(path.basename(file)).update(packed).digest();
  if (!sum.equals(bytes.subarray(0, 32))) throw new Error('corrupt ' + file);
  const t2 = performance.now();
  const filtered = packed.readUInt32BE(0) === magic;
  const w = filtered ? packed.readUInt32LE(4) : 0;
  let px = zlib.zstdDecompressSync(filtered ? packed.subarray(8) : packed, { maxOutputLength: size, chunkSize: size + 1 });
  const t3 = performance.now();
  let out;
  if (filtered) {
    if (px.byteOffset % 4) px = Buffer.from(px);
    const delta = new Uint32Array(px.buffer, px.byteOffset, px.byteLength / 4);
    const pixels = new Uint32Array(delta.length);
    pixels.set(delta.subarray(0, w));
    for (let i = w; i < pixels.length; i++) pixels[i] = (delta[i] + pixels[i - w]) | 0;
    out = new Uint8Array(pixels.buffer);
  } else out = new Uint8Array(px);
  const t4 = performance.now();
  return { out, filtered, readMs: t1 - t0, checksumMs: t2 - t1, zstdMs: t3 - t2, unfilterMs: t4 - t3, decodeMs: t4 - t1 };
}

const rows = [];
let filteredCount = 0;
for (const [i, f] of files.entries()) {
  const t = performance.now();
  const viaServer = await readFrame(f, size);
  const readFrameMs = performance.now() - t;
  if (!viaServer) throw new Error('readFrame failed on ' + f);
  const s = steps(f);
  if (i === 0 && !Buffer.from(s.out).equals(Buffer.from(viaServer))) throw new Error('inline decode differs from readFrame');
  if (s.filtered) filteredCount++;
  rows.push({ readFrameMs, readMs: s.readMs, checksumMs: s.checksumMs, zstdMs: s.zstdMs, unfilterMs: s.unfilterMs, decodeMs: s.decodeMs });
}
const stat = (k) => ({
  median: round(
    quantile(
      rows.map((r) => r[k]),
      0.5,
    ),
  ),
  p95: round(
    quantile(
      rows.map((r) => r[k]),
      0.95,
    ),
  ),
});
console.log(
  JSON.stringify({
    dir,
    frame: [width, height],
    frames: files.length,
    filtered: filteredCount,
    meanFileBytes: Math.round(files.reduce((n, f) => n + fs.statSync(f).size, 0) / files.length),
    node: process.version,
    ...Object.fromEntries(['readFrameMs', 'readMs', 'checksumMs', 'zstdMs', 'unfilterMs', 'decodeMs'].map((k) => [k, stat(k)])),
  }),
);
process.exit(0);
