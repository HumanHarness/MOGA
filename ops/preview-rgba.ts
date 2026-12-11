import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Bind the packed bytes to their frame identity and verify the decompressed RGBA length.
export const checksum = (file: string, bytes: Buffer) => crypto.createHash('sha256').update(path.basename(file)).update(bytes).digest();
// The legacy payload starts with the Zstandard magic. MUP1 starts with its own magic, a little-endian
// width, then a Zstandard frame of unsigned 32-bit pixel differences from the preceding row.
// The cache is shared with segment bakes. They still publish ordinary Zstandard frames.
const magic = 0x4d555031; // ASCII MUP1
const zlib = () => process.getBuiltinModule('node:zlib');
const chunkSize = (size: number) => Math.max(64, Math.min(512 * 1024, size));
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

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

export async function encodeFrame(file: string, px: Buffer, width?: number): Promise<Buffer> {
  let input: Buffer | Uint32Array = px;
  let level = 1;
  if (littleEndian && width && width > 0 && Number.isInteger(width) && width * 4 < px.length && px.length >= 1024 && px.length % (4 * width) === 0) {
    const src = words(px);
    const changed = changes(src);
    if (changed > 128) {
      const delta = new Uint32Array(src.length);
      delta.set(src.subarray(0, width));
      const current = src.subarray(width);
      const target = delta.subarray(width);
      for (let i = 0; i < target.length; i++) target[i] = (current[i]! - src[i]!) | 0;
      input = delta;
    } else if (changed > 32) level = 2;
  }
  const packed = await new Promise<Buffer>((ok, fail) =>
    zlib().zstdCompress(input, { chunkSize: chunkSize(px.length), params: { [zlib().constants.ZSTD_c_compressionLevel]: level } }, (err, result) =>
      err ? fail(err) : ok(result),
    ),
  );
  const filtered = input !== px;
  const bytes = Buffer.allocUnsafe(32 + (filtered ? 8 : 0) + packed.length);
  if (filtered) {
    bytes.writeUInt32BE(magic, 32);
    bytes.writeUInt32LE(width!, 36);
  }
  packed.copy(bytes, filtered ? 40 : 32);
  checksum(file, bytes.subarray(32)).copy(bytes);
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
    const packed = bytes.subarray(32);
    if (bytes.length < 32 || !checksum(file, packed).equals(bytes.subarray(0, 32))) return void discard(file);
    const filtered = packed.length >= 8 && packed.readUInt32BE(0) === magic;
    const width = filtered ? packed.readUInt32LE(4) : 0;
    if (filtered && (!width || size % (4 * width))) return;
    // The caller has already bounded this frame. One spare byte lets zlib reach end-of-stream
    // without allocating a second output chunk for an exactly full first one.
    let px = await new Promise<Buffer>((ok, fail) =>
      zlib().zstdDecompress(filtered ? packed.subarray(8) : packed, { maxOutputLength: size, chunkSize: Math.max(64, size + 1) }, (err, bytes) =>
        err ? fail(err) : ok(bytes),
      ),
    );
    if (px.length !== size) return;
    if (filtered) {
      if (!littleEndian) px.swap32();
      const pixels = words(px);
      const target = pixels.subarray(width);
      for (let i = 0; i < target.length; i++) target[i] = (target[i]! + pixels[i]!) | 0;
      px = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      if (!littleEndian) px.swap32();
    }
    if (touch && Date.now() - lastUse > 1000) {
      const now = new Date();
      await fs.promises.utimes(file, now, now).catch(() => {});
    }
    return px;
  } catch {
    // Absent, evicted, truncated or corrupt: ask this same capture backend for it.
  }
}
