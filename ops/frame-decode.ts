import type { Worker } from 'node:worker_threads';

// Decoding a baked preview frame (checksum, Zstandard, row predictor) took the stage server's one thread: 4K read 22
// frames a second from disk on the Mac mini, 8 threads 137 (bench/live-or-bake/README.md). A few worker threads do it
// instead. Their code is the one function below, sent as source, so the bundled CLI (scripts/engine-build.ts) needs no
// second file. Where no worker starts, the same function runs on this thread.

/** What one decode answers: the pixels, `corrupt` (remove the file), or undefined (a payload this version can't read). */
export type Decoded = Uint8Array | 'corrupt' | undefined;

/** Self-contained: it runs in a worker from its source text, so it may name only its arguments and built-in modules. */
function decode(name: string, bytes: Uint8Array, size: number): Decoded {
  const crypto = process.getBuiltinModule('node:crypto');
  const zlib = process.getBuiltinModule('node:zlib');
  const magic = 0x4d555031; // ASCII MUP1
  if (bytes.length < 32) return 'corrupt';
  const packed = Buffer.from(bytes.buffer, bytes.byteOffset + 32, bytes.length - 32);
  const sum = crypto.createHash('sha256').update(name).update(packed).digest();
  if (!sum.equals(Buffer.from(bytes.buffer, bytes.byteOffset, 32))) return 'corrupt';
  const filtered = packed.length >= 8 && packed.readUInt32BE(0) === magic;
  const width = filtered ? packed.readUInt32LE(4) : 0;
  if (filtered && (!width || size % (4 * width))) return;
  let px: Buffer;
  try {
    // One spare byte lets zlib reach end-of-stream without a second output chunk for an exactly full first one.
    px = zlib.zstdDecompressSync(filtered ? packed.subarray(8) : packed, { maxOutputLength: size, chunkSize: Math.max(64, size + 1) });
  } catch {
    return; // its checksum holds: a payload a newer version wrote
  }
  if (px.length !== size) return;
  // zlib's output can't move to another thread. Undoing the row predictor writes a fresh buffer that can, in the same
  // pass; an unfiltered frame is copied.
  if (!filtered) return new Uint8Array(px);
  if (px.byteOffset % 4) px = Buffer.from(px);
  const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (!little) px.swap32();
  const delta = new Uint32Array(px.buffer, px.byteOffset, px.byteLength / 4);
  const pixels = new Uint32Array(delta.length);
  pixels.set(delta.subarray(0, width));
  for (let i = width; i < pixels.length; i++) pixels[i] = (delta[i]! + pixels[i - width]!) | 0;
  const out = new Uint8Array(pixels.buffer);
  if (!little) Buffer.from(pixels.buffer).swap32();
  return out;
}

function worker() {
  const { parentPort } = process.getBuiltinModule('node:worker_threads');
  parentPort!.on('message', (m: { id: number; name: string; bytes: Uint8Array; size: number }) => {
    const out = decode(m.name, m.bytes, m.size);
    parentPort!.postMessage({ id: m.id, out }, out instanceof Uint8Array ? [out.buffer as ArrayBuffer] : []);
  });
}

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
    const w: Worker = new Worker(`const decode = ${decode.toString()};\n(${worker.toString()})()`, { eval: true });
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
      if (!all.size) for (const j of waiting.splice(0)) j.done(decode(j.name, j.bytes, j.size));
    });
    all.add(w);
    return w;
  } catch {
    broken = true;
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
    else done(decode(name, own, size));
  });
}
