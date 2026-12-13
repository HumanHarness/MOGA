import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { decodeFrame, xxh128 } from './frame-decode.ts';

// The layout a frame is written in (MOG2), read by ops/frame-decode.ts and the engine (engine/src/baked.rs):
//
//   0   "MOG2"
//   4   XXH3-128 (canonical, big-endian) of the file's name, then every byte from 20 on: binds the bytes to the frame
//       they are, and finds a damaged or truncated file (not one made to pass on purpose: this is a cache)
//   20  width, u32 LE (0: the pixels are not rows, one chunk)
//   24  flags, u32 LE: bit 0, each pixel is stored as its difference from the one above (u32, wrapping), the first row
//       of every chunk as it is
//   28  n, u32 LE: the chunks
//   32  each chunk's packed length, u32 LE, n of them
//   then the chunks: chunk k is a Zstandard frame of rows floor(k·rows/n) to floor((k+1)·rows/n), on its own, so the
//   chunks of one frame decode on as many threads at once (bench/live-or-bake section F: a 4K frame back in 6.4 ms
//   on 8 threads instead of 34, 0.3 % more bytes)
//
// Frames written before it (a SHA-256, then Zstandard or MUP1) are still read; segment bakes still write those.
// `checksum` makes that older header, for tests that write one.
export const checksum = (file: string, bytes: Buffer) => crypto.createHash('sha256').update(path.basename(file)).update(bytes).digest();
const zlib = () => process.getBuiltinModule('node:zlib');
const chunkSize = (size: number) => Math.max(64, Math.min(512 * 1024, size));
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
/** Chunks of a frame with rows: as many as the engine decodes a frame on (moga-baked, 8 threads). */
const CHUNKS = 8;

function words(bytes: Buffer) {
  // Capture and native zlib buffers are normally aligned. A sliced buffer can start at any byte.
  if (bytes.byteOffset % 4) bytes = Buffer.from(bytes);
  return new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

/** Compare adjacent pixels at 256 evenly spaced positions before allocating a prediction buffer. */
function changes(src: Uint32Array): number {
  let count = 0;
  for (let j = 0; j < 256; j++) {
    const i = 1 + Math.floor((j * (src.length - 1)) / 256);
    if (src[i] !== src[i - 1]) count++;
  }
  return count;
}

const pack = (input: Uint8Array, level: number) =>
  new Promise<Buffer>((ok, fail) =>
    zlib().zstdCompress(input, { chunkSize: chunkSize(input.byteLength), params: { [zlib().constants.ZSTD_c_compressionLevel]: level } }, (err, result) =>
      err ? fail(err) : ok(result),
    ),
  );

export async function encodeFrame(file: string, px: Buffer, width?: number): Promise<Buffer> {
  const rowed = !!width && width > 0 && Number.isInteger(width) && px.length % (4 * width) === 0;
  const rows = rowed ? px.length / (4 * width!) : 0;
  const n = rowed ? Math.max(1, Math.min(CHUNKS, rows)) : 1;
  let input: Uint8Array = px;
  let level = 1,
    predicted = false;
  if (littleEndian && rowed && width! * 4 < px.length && px.length >= 1024) {
    const src = words(px);
    const changed = changes(src);
    if (changed > 128) {
      // each pixel less the one above, but the first row of every chunk as it is, so each chunk decodes on its own
      const delta = new Uint32Array(src.length);
      for (let k = 0; k < n; k++) {
        const from = Math.floor((k * rows) / n) * width!,
          to = Math.floor(((k + 1) * rows) / n) * width!;
        delta.set(src.subarray(from, Math.min(to, from + width!)), from);
        for (let i = from + width!; i < to; i++) delta[i] = (src[i]! - src[i - width!]!) | 0;
      }
      input = new Uint8Array(delta.buffer);
      predicted = true;
    } else if (changed > 32) level = 2;
  }
  const bands = Array.from({ length: n }, (_, k) => {
    const from = rowed ? Math.floor((k * rows) / n) * width! * 4 : 0,
      to = rowed ? Math.floor(((k + 1) * rows) / n) * width! * 4 : px.length;
    return input.subarray(from, to);
  });
  const packed = await Promise.all(bands.map((b) => pack(b, level)));
  const head = 32 + 4 * n;
  const bytes = Buffer.allocUnsafe(head + packed.reduce((sum, p) => sum + p.length, 0));
  bytes.write('MOG2', 0, 'latin1');
  bytes.writeUInt32LE(rowed ? width! : 0, 20);
  bytes.writeUInt32LE(predicted ? 1 : 0, 24);
  bytes.writeUInt32LE(n, 28);
  let at = head;
  packed.forEach((p, k) => {
    bytes.writeUInt32LE(p.length, 32 + 4 * k);
    p.copy(bytes, at);
    at += p.length;
  });
  Buffer.from((await xxh128())([Buffer.from(path.basename(file)), bytes.subarray(20)])).copy(bytes, 4);
  return bytes;
}

// A frame whose bytes fail their own checksum (or exceed any frame of its size) is corrupt in every version: remove
// it, so the next bake captures it again (a bake counts a frame that exists as kept, framePresent). A payload this
// version cannot decode stays: a newer version may have written it.
function discard(file: string) {
  fs.promises.rm(file, { force: true }).catch(() => {});
}

/** A kept frame for a bake that does not need its pixels: present at a plausible size. Marks it recently used. The
 * reader checks its checksum (readFrame) and removes it if corrupt. */
export async function framePresent(file: string, size: number): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || stat.size < 32 || stat.size > size * 1.01 + 1024) return false;
    if (Date.now() - stat.mtimeMs > 1000) {
      const now = new Date();
      await fs.promises.utimes(file, now, now).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

/** `touch` marks a hit as recently used, so pruning (oldest modification first) keeps the frames still being read. */
export async function readFrame(file: string, size: number, touch = false): Promise<Buffer | undefined> {
  try {
    const handle = await fs.promises.open(file, 'r');
    let bytes: Buffer;
    let lastUse = 0;
    try {
      // Even incompressible Zstandard output has less than 1% framing overhead. Bound allocation on a malformed file.
      const stat = await handle.stat();
      lastUse = stat.mtimeMs;
      if (stat.size > size * 1.01 + 1024) return void discard(file);
      bytes = await handle.readFile();
    } finally {
      await handle.close();
    }
    // Checksum, Zstandard and the row predictor run on a worker (ops/frame-decode.ts): the server reads many at once.
    const px = await decodeFrame(path.basename(file), bytes, size);
    if (px === 'corrupt') return void discard(file);
    if (!px) return;
    if (touch && Date.now() - lastUse > 1000) {
      const now = new Date();
      await fs.promises.utimes(file, now, now).catch(() => {});
    }
    return Buffer.isBuffer(px) ? px : Buffer.from(px.buffer, px.byteOffset, px.byteLength);
  } catch {
    // Absent, evicted, truncated or corrupt: ask this same capture backend for it.
  }
}
