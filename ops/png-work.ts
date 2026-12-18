// Reading and writing a cover's PNG, off the server's thread. A 1080p picture takes pngjs 100-300 ms each way, and
// `moga serve` answers everything from one thread, so a Home card being made held up the project being opened. One
// worker does it, kept while there is work and let go of IDLE_MS after, with the memory it took. Its code is the
// functions below, sent as source (as ops/frame-decode.ts does), so the bundled CLI needs no second file; it loads
// pngjs from where it is installed (scripts/engine-build.ts KEEP). Where no worker starts (a browser tab), the same
// functions run on this thread.
import type { Worker } from 'node:worker_threads';
import { PNG } from 'pngjs';

export type Pixels = { width: number; height: number; data: Uint8Array };

/** How long the worker is kept after its last picture. */
const IDLE_MS = 30_000;

// ---- self-contained: they run in the worker from their source text, so they name only their arguments (a bundler may
// rename what is outside a function)

/** RGBA as the engine reads it back (premultiplied) as a PNG. */
function write(png: typeof PNG, rgba: Uint8Array, width: number, height: number): Uint8Array {
  const out = new png({ width, height });
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    for (let c = 0; c < 3; c++) out.data[i + c] = a === 0 || a === 255 ? rgba[i + c]! : Math.min(255, Math.round((rgba[i + c]! * 255) / a));
    out.data[i + 3] = a;
  }
  return png.sync.write(out);
}

/** Pixels shrunk to `w` wide, each the mean of the block it covers, weighted by alpha so a clear edge never darkens. */
export function shrink(
  p: { width: number; height: number; data: Uint8Array | Uint8ClampedArray },
  w: number,
): { width: number; height: number; data: Uint8ClampedArray } {
  const h = Math.max(1, Math.round((p.height * w) / p.width));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * p.height) / h),
      y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * p.width) / w),
        x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / w));
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * p.width + xx) * 4;
          const al = p.data[i + 3]!;
          r += p.data[i]! * al;
          g += p.data[i + 1]! * al;
          b += p.data[i + 2]! * al;
          a += al;
        }
      const o = (y * w + x) * 4;
      if (a) out.set([r / a, g / a, b / a, a / ((y1 - y0) * (x1 - x0))], o);
    }
  }
  return { width: w, height: h, data: out };
}

/** A PNG's pixels, shrunk (`smaller`) to `max` wide when it is wider. */
function read(png: typeof PNG, smaller: typeof shrink, bytes: Uint8Array, max?: number): Pixels {
  const p = png.sync.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length));
  const { width, height, data } = max && p.width > max ? smaller(p, max) : p;
  return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

function worker(pngjs: string, encode: typeof write, decode: typeof read, smaller: typeof shrink) {
  const { parentPort } = process.getBuiltinModule('node:worker_threads');
  const { PNG: png } = process.getBuiltinModule('node:module').createRequire(pngjs)(pngjs) as { PNG: typeof PNG };
  // zlib's memory cannot move to another thread; a copy of just the bytes can
  const own = (b: Uint8Array) => new Uint8Array(b);
  parentPort!.on('message', (m: { id: number } & Work) => {
    try {
      const out = 'rgba' in m ? own(encode(png, m.rgba, m.width, m.height)) : decode(png, smaller, m.bytes, m.max);
      if (!(out instanceof Uint8Array)) out.data = own(out.data);
      parentPort!.postMessage({ id: m.id, out }, [(out instanceof Uint8Array ? out : out.data).buffer as ArrayBuffer]);
    } catch (e) {
      parentPort!.postMessage({ id: m.id, error: (e as Error).message });
    }
  });
}

// ---- this thread's side

type Work = { rgba: Uint8Array; width: number; height: number } | { bytes: Uint8Array; max?: number };
type Job = { work: Work; done(out: Uint8Array | Pixels): void; fail(e: Error): void };
type Running = { w: Worker; jobs: Map<number, Job>; idle?: NodeJS.Timeout };
let running: Running | undefined;
let broken = false;
let ids = 0;

/** The same work on this thread, where no worker runs. */
function here({ work, done, fail }: Job) {
  try {
    done('rgba' in work ? write(PNG, work.rgba, work.width, work.height) : read(PNG, shrink, work.bytes, work.max));
  } catch (e) {
    fail(e as Error);
  }
}

function start(): Running | undefined {
  if (broken) return;
  try {
    // looked up when first needed: the web version has no threads
    const { Worker } = process.getBuiltinModule('node:worker_threads');
    const pngjs = process.getBuiltinModule('node:url').fileURLToPath(import.meta.resolve('pngjs'));
    const w = new Worker(`(${worker})(${JSON.stringify(pngjs)}, ${write}, ${read}, ${shrink})`, { eval: true });
    const r: Running = { w, jobs: new Map() };
    w.on('message', (m: { id: number; out: Uint8Array | Pixels; error?: string }) => {
      const job = r.jobs.get(m.id);
      r.jobs.delete(m.id);
      if (!r.jobs.size) {
        // an idle worker does not keep the process alive, nor its memory
        w.unref();
        r.idle = setTimeout(() => {
          if (running === r) running = undefined;
          void w.terminate();
        }, IDLE_MS).unref();
      }
      if (m.error === undefined) job?.done(m.out);
      else job?.fail(new Error(m.error));
    });
    // one that cannot run (pngjs not found) starts no more: the work is done here
    w.on('error', () => {
      broken = true;
      if (running === r) running = undefined;
      const left = [...r.jobs.values()];
      r.jobs.clear();
      left.forEach(here);
    });
    return r;
  } catch {
    broken = true;
  }
}

const run = (work: Work) =>
  new Promise<Uint8Array | Pixels>((done, fail) => {
    const job: Job = { work, done, fail };
    const r = (running ??= start());
    if (!r) return here(job);
    clearTimeout(r.idle);
    const id = ++ids;
    r.jobs.set(id, job);
    r.w.ref();
    r.w.postMessage({ id, ...work });
  });

/** RGBA as the engine reads it back (premultiplied) as a PNG's bytes. */
export const writePng = (rgba: Uint8Array, width: number, height: number) => run({ rgba, width, height }) as Promise<Uint8Array>;

/** How wide a PNG is, from its header alone. */
export const pngWidth = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(16);
const pngHeight = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(20);

/** A picture of at most this many pixels (a placeholder's still) is read here, in about a millisecond: in the worker it
 * would wait behind a whole cover. */
const SMALL = 256 * 256;

/** A PNG's pixels, at most `max` wide (in proportion). */
export function readPng(bytes: Uint8Array, max?: number): Promise<Pixels> {
  const work: Work = { bytes, ...(max ? { max } : {}) };
  const small = bytes.length >= 24 && pngWidth(bytes) * pngHeight(bytes) <= SMALL;
  return (small ? new Promise<Uint8Array | Pixels>((done, fail) => here({ work, done, fail })) : run(work)) as Promise<Pixels>;
}
