// Lossless WebKit intermediates. A cache hit feeds FFmpeg the exact RGBA bytes a capture supplied.
// Chromium has its own PNG cache. Neither renderer reads the other's pictures or decodes an MP4.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MiB = 2 ** 20;
const FRAME_BUDGET = 256 * MiB;
const FRAME_LIMIT = 4096;
const BATCH_BYTES = 32 * MiB;
const SUFFIX = '.rgba.z';
let seq = 0;

/** Drop the oldest intermediates first. A partial capture and a published MP4 can never be mistaken for a frame. */
export function pruneBakeFrames(dir: string, budget: number) {
  if (!fs.existsSync(dir)) return { bytes: 0, removed: false };
  const names = fs.readdirSync(dir);
  // A killed process may leave an unpublished intermediate. Never unlink a live writer's partial.
  for (const name of names) {
    const pid = /^[0-9a-f]{64}\.rgba\.z\.(\d+)\.\d+\.part$/.exec(name)?.[1];
    if (!pid) continue;
    try {
      process.kill(Number(pid), 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') fs.rmSync(path.join(dir, name), { force: true });
    }
  }
  const files = names
    .filter((f) => f.endsWith(SUFFIX))
    .flatMap((name) => {
      const file = path.join(dir, name);
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? [{ file, size: stat.size, time: stat.mtimeMs }] : [];
    })
    .sort((a, b) => a.time - b.time);
  let bytes = files.reduce((sum, f) => sum + f.size, 0);
  let removed = false;
  for (const [i, f] of files.entries()) {
    if (bytes <= Math.min(budget, FRAME_BUDGET) && files.length - i <= FRAME_LIMIT) break;
    fs.rmSync(f.file, { force: true });
    bytes -= f.size;
    removed = true;
  }
  return { bytes, removed };
}

/** Limit growth during a long bake without scanning the directory after every frame or second. */
export function frameWriterBudget(dir: string, budget: number) {
  let bytes = 0,
    files = 0;
  return (added: number) => {
    bytes += added;
    if (++files >= 128 || bytes >= BATCH_BYTES) {
      pruneBakeFrames(dir, budget);
      bytes = files = 0;
    }
  };
}

// Use Node's native zlib only when a desktop capture actually runs. The registry also loads in the tab.
const zlib = () => process.getBuiltinModule('node:zlib');
function compress(px: Buffer): Promise<Buffer> {
  return new Promise((ok, fail) =>
    zlib().zstdCompress(px, { params: { [zlib().constants.ZSTD_c_compressionLevel]: 1 } }, (err, bytes) => (err ? fail(err) : ok(bytes))),
  );
}
// Bind the packed bytes to their frame identity and verify the decompressed RGBA length.
const checksum = (file: string, bytes: Buffer) => crypto.createHash('sha256').update(path.basename(file)).update(bytes).digest();
async function readFrame(file: string, size: number): Promise<Buffer | undefined> {
  try {
    const handle = await fs.promises.open(file, 'r');
    let bytes: Buffer;
    try {
      // Even incompressible Zstandard output has less than 1% framing overhead. Bound allocation on a malformed file.
      if ((await handle.stat()).size > size * 1.01 + 1024) return;
      bytes = await handle.readFile();
    } finally {
      await handle.close();
    }
    const packed = bytes.subarray(32);
    if (!checksum(file, packed).equals(bytes.subarray(0, 32))) return;
    const px = await new Promise<Buffer>((ok, fail) => zlib().zstdDecompress(packed, { maxOutputLength: size }, (err, bytes) => (err ? fail(err) : ok(bytes))));
    if (px.length === size) return px;
  } catch {
    // Absent, evicted, truncated or corrupt: ask this same capture backend for it.
  }
}

export type BakeCounts = { drawn: number; reused: number; encodes: number };
type CaptureFrames = (frames: number[], got: (n: number, px: Buffer) => Promise<void>) => Promise<void>;

/** Read at most a batch of hits into memory. Native misses arrive in request order, with backpressure.
 * Independent workers publish complete intermediates by rename. A concurrent eviction simply becomes a miss. */
export async function feedBakeFrames(o: {
  dir: string;
  backend: string;
  keys: string[];
  from: number;
  size: number;
  fresh: boolean;
  stored: (bytes: number) => void;
  signal?: AbortSignal;
  counts: BakeCounts;
  capture: CaptureFrames;
  write: (px: Buffer) => Promise<void>;
  told: (done: number) => void;
}) {
  const batch = Math.max(1, Math.min(32, Math.floor(BATCH_BYTES / o.size)));
  const cacheable = o.size <= BATCH_BYTES;
  if (cacheable) fs.mkdirSync(o.dir, { recursive: true });
  for (let start = 0; start < o.keys.length; start += batch) {
    o.signal?.throwIfAborted();
    const files = o.keys.slice(start, start + batch).map((key) =>
      path.join(
        o.dir,
        crypto
          .createHash('sha256')
          .update(o.backend + ':' + key)
          .digest('hex') + SUFFIX,
      ),
    );
    const hits = await Promise.all(files.map((file) => (cacheable && !o.fresh ? readFrame(file, o.size) : undefined)));
    const missing = hits.flatMap((px, i) => (px ? [] : [o.from + start + i]));
    let i = 0;
    const send = async (px: Buffer) => {
      o.signal?.throwIfAborted();
      await o.write(px);
      o.told(start + ++i);
    };
    const sendHits = async () => {
      while (hits[i]) {
        await send(hits[i]!);
        o.counts.reused++;
      }
    };
    await sendHits();
    if (missing.length)
      await o.capture(missing, async (n, px) => {
        o.counts.drawn++;
        o.signal?.throwIfAborted();
        if (n !== o.from + start + i || px.length !== o.size) throw new Error('capture returned unexpected frame or dimensions');
        if (cacheable) {
          const file = files[i]!;
          const tmp = file + '.' + process.pid + '.' + ++seq + '.part';
          const packed = await compress(px);
          o.signal?.throwIfAborted();
          try {
            await fs.promises.writeFile(tmp, Buffer.concat([checksum(file, packed), packed]));
            o.signal?.throwIfAborted();
            fs.renameSync(tmp, file);
            o.stored(32 + packed.length);
          } finally {
            fs.rmSync(tmp, { force: true });
          }
        }
        await send(px);
        await sendHits();
      });
    if (i !== files.length) throw new Error('capture ended before all requested frames arrived');
  }
}
