import type { Worker } from 'node:worker_threads';

// Decoding a baked preview frame (checksum, Zstandard, row predictor) took the stage server's one thread: 4K read 22
// frames a second from disk on the Mac mini, 8 threads 137 (bench/live-or-bake/README.md). A few worker threads do it
// instead. Their code is the one function below, sent as source, so the bundled CLI (scripts/engine-build.ts) needs no
// second file. Where no worker starts, the same function runs on this thread.

/** What one decode answers: the pixels, `corrupt` (remove the file), or undefined (a payload this version can't read). */
export type Decoded = Uint8Array | 'corrupt' | undefined;

/** XXH3-128 of `parts` one after another, in its canonical (big-endian) bytes. */
export type Xxh128 = (parts: Uint8Array[]) => Uint8Array;

/** Self-contained: it runs in a worker from its source text, so it may name only its arguments and built-in modules.
 * Reads both layouts ops/preview-rgba.ts writes (MOG2, and the SHA-256 one before it). */
function decode(name: string, bytes: Uint8Array, size: number, xxh: Xxh128): Decoded {
  const crypto = process.getBuiltinModule('node:crypto');
  const zlib = process.getBuiltinModule('node:zlib');
  const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  // One spare byte lets zlib reach end-of-stream without a second output chunk for an exactly full first one.
  const inflate = (packed: Buffer, n: number) => zlib.zstdDecompressSync(packed, { maxOutputLength: n, chunkSize: Math.max(64, n + 1) });
  /** Undoes the row predictor of `delta` (rows of `width` pixels, the first as it is) into `out`. */
  const unpredict = (delta: Buffer, width: number, out: Uint32Array) => {
    if (delta.byteOffset % 4) delta = Buffer.from(delta);
    if (!little) delta.swap32();
    const d = new Uint32Array(delta.buffer, delta.byteOffset, delta.byteLength / 4);
    out.set(d.subarray(0, width));
    for (let i = width; i < out.length; i++) out[i] = (d[i]! + out[i - width]!) | 0;
  };
  if (all.length >= 32 && all.toString('latin1', 0, 4) === 'MOG2') {
    const nameBytes = Buffer.from(name);
    if (!Buffer.from(xxh([nameBytes, all.subarray(20)])).equals(all.subarray(4, 20))) return 'corrupt';
    const width = all.readUInt32LE(20),
      flags = all.readUInt32LE(24),
      n = all.readUInt32LE(28);
    const rows = width ? size / (4 * width) : 0;
    if (!n || (width ? !Number.isInteger(rows) || n > rows : n !== 1) || all.length < 32 + 4 * n) return;
    const out = new Uint8Array(size);
    const words = new Uint32Array(out.buffer);
    let at = 32 + 4 * n;
    for (let k = 0; k < n; k++) {
      const len = all.readUInt32LE(32 + 4 * k);
      const from = width ? Math.floor((k * rows) / n) * width * 4 : 0,
        to = width ? Math.floor(((k + 1) * rows) / n) * width * 4 : size;
      let band: Buffer;
      try {
        band = inflate(all.subarray(at, at + len), to - from);
      } catch {
        return; // its checksum holds: a payload a newer version wrote
      }
      if (band.length !== to - from) return;
      if (flags & 1) unpredict(band, width, words.subarray(from / 4, to / 4));
      else out.set(band, from);
      at += len;
    }
    if (!little && flags & 1) Buffer.from(out.buffer).swap32();
    return out;
  }
  // Before MOG2: a SHA-256 of the name and the payload, then a Zstandard frame of the pixels or MUP1 (its magic, a
  // little-endian width, a Zstandard frame of each pixel's difference from the one above).
  if (all.length < 32) return 'corrupt';
  const packed = all.subarray(32);
  const sum = crypto.createHash('sha256').update(name).update(packed).digest();
  if (!sum.equals(all.subarray(0, 32))) return 'corrupt';
  const filtered = packed.length >= 8 && packed.readUInt32BE(0) === 0x4d555031; // ASCII MUP1
  const width = filtered ? packed.readUInt32LE(4) : 0;
  if (filtered && (!width || size % (4 * width))) return;
  let px: Buffer;
  try {
    px = inflate(filtered ? packed.subarray(8) : packed, size);
  } catch {
    return;
  }
  if (px.length !== size) return;
  // zlib's output can't move to another thread. Undoing the row predictor writes a fresh buffer that can, in the same
  // pass; an unfiltered frame is copied.
  if (!filtered) return new Uint8Array(px);
  const pixels = new Uint32Array(size / 4);
  unpredict(px, width, pixels);
  const out = new Uint8Array(pixels.buffer);
  if (!little) Buffer.from(pixels.buffer).swap32();
  return out;
}

/** XXH3-128 from hash-wasm, whose path `require` loads: the worker's own (it can import nothing), and this thread's. */
async function xxhFrom(
  load: () => { createXXHash128(): Promise<{ init(): unknown; update(b: Uint8Array): unknown; digest(f: 'binary'): Uint8Array }> },
): Promise<Xxh128> {
  const h = await load().createXXHash128();
  return (parts) => {
    h.init();
    for (const p of parts) h.update(p);
    return h.digest('binary');
  };
}

function worker(hashWasm: string) {
  const { parentPort } = process.getBuiltinModule('node:worker_threads');
  const { createRequire } = process.getBuiltinModule('node:module');
  const ready = xxhFrom(() => createRequire(hashWasm)(hashWasm));
  parentPort!.on('message', async (m: { id: number; name: string; bytes: Uint8Array; size: number }) => {
    const out = decode(m.name, m.bytes, m.size, await ready);
    parentPort!.postMessage({ id: m.id, out }, out instanceof Uint8Array ? [out.buffer as ArrayBuffer] : []);
  });
}

/** Where hash-wasm is installed (kept beside the bundled CLI, scripts/engine-build.ts KEEP). */
const hashWasm = () => process.getBuiltinModule('node:url').fileURLToPath(import.meta.resolve('hash-wasm'));
let here: Promise<Xxh128> | undefined;
/** XXH3-128 on this thread: for writing a frame (ops/preview-rgba.ts), and decoding where no worker runs. */
export const xxh128 = () => (here ??= import('hash-wasm').then((m) => xxhFrom(() => m)));

/** Leaves one core for the server and the page; at most 8, which already read 4K faster than it plays. */
const threads = () => Math.max(1, Math.min(8, (process.getBuiltinModule('node:os').availableParallelism?.() ?? 2) - 1));

type Job = { id: number; name: string; bytes: Uint8Array; size: number; done: (d: Decoded) => void };
const idle: Worker[] = [];
const all = new Set<Worker>();
const waiting: Job[] = [];
const busy = new Map<Worker, Job>();
let ids = 0;
let broken = false;

function start(): Worker | undefined {
  if (broken) return;
  try {
    if (all.size >= threads()) return;
    // Looked up when first needed: the web version (web/vite.config.ts) has no threads, and decodes here.
    const { Worker } = process.getBuiltinModule('node:worker_threads');
    const w: Worker = new Worker(
      `const decode = ${decode.toString()};\nconst xxhFrom = ${xxhFrom.toString()};\n(${worker.toString()})(${JSON.stringify(hashWasm())})`,
      {
        eval: true,
      },
    );
    w.on('message', (m: { id: number; out: Decoded }) => {
      const job = busy.get(w);
      busy.delete(w);
      if (job?.id === m.id) job.done(m.out instanceof Uint8Array ? Buffer.from(m.out.buffer, m.out.byteOffset, m.out.byteLength) : m.out);
      next(w);
    });
    // A worker that fails starts no more: the rest decode on this thread.
    w.on('error', () => {
      broken = true;
      all.delete(w);
      const job = busy.get(w);
      busy.delete(w);
      // Its bytes went to the worker: a miss, which the stage asks the bake for again.
      job?.done(undefined);
      if (!all.size) for (const j of waiting.splice(0)) void inline(j);
    });
    all.add(w);
    return w;
  } catch {
    broken = true;
  }
}

/** Decodes on this thread, where no worker runs. */
async function inline(job: Job) {
  try {
    job.done(decode(job.name, job.bytes, job.size, await xxh128()));
  } catch {
    job.done(undefined);
  }
}

function next(w: Worker) {
  const job = waiting.shift();
  if (!job) {
    // An idle worker does not keep the process alive; one with a job does, until it answers.
    w.unref();
    idle.push(w);
    return;
  }
  send(w, job);
}

function send(w: Worker, job: Job) {
  w.ref();
  busy.set(w, job);
  w.postMessage({ id: job.id, name: job.name, bytes: job.bytes, size: job.size }, [job.bytes.buffer as ArrayBuffer]);
}

/** Decodes the packed frame `bytes` read from the file named `name`, on a worker where one runs. Takes `bytes`. */
export function decodeFrame(name: string, bytes: Uint8Array, size: number): Promise<Decoded> {
  // A buffer that shares its memory (Node's small-file pool) can't move to a worker: copy it to its own.
  const own =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && !(bytes.buffer instanceof SharedArrayBuffer) ? bytes : new Uint8Array(bytes);
  return new Promise((done) => {
    const job: Job = { id: ++ids, name, bytes: own, size, done };
    const w = idle.pop() ?? start();
    if (w) send(w, job);
    else if (all.size) waiting.push(job);
    else void inline(job);
  });
}
