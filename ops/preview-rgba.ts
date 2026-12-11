import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Bind the packed bytes to their frame identity and verify the decompressed RGBA length.
export const checksum = (file: string, bytes: Buffer) => crypto.createHash('sha256').update(path.basename(file)).update(bytes).digest();
export async function readFrame(file: string, size: number, playback = false): Promise<Buffer | undefined> {
  try {
    const handle = await fs.promises.open(file, 'r');
    let bytes: Buffer;
    let lastUse = 0;
    try {
      // Even incompressible Zstandard output has less than 1% framing overhead. Bound allocation on a malformed file.
      const stat = await handle.stat();
      lastUse = stat.mtimeMs;
      if (stat.size > size * 1.01 + 1024) return;
      bytes = await handle.readFile();
    } finally {
      await handle.close();
    }
    const packed = bytes.subarray(32);
    if (!checksum(file, packed).equals(bytes.subarray(0, 32))) return;
    const px = await new Promise<Buffer>((ok, fail) =>
      process.getBuiltinModule('node:zlib').zstdDecompress(packed, { maxOutputLength: size }, (err, bytes) => (err ? fail(err) : ok(bytes))),
    );
    if (px.length !== size) return;
    if (playback && Date.now() - lastUse > 1000) {
      const now = new Date();
      await fs.promises.utimes(file, now, now).catch(() => {});
    }
    return px;
  } catch {
    // Absent, evicted, truncated or corrupt: ask this same capture backend for it.
  }
}
