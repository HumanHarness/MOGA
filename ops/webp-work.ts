// A picture kept as a lossless WebP, off the server's thread. libwebp takes 0.5 to 2 s for a 1080p frame, near 5 s on a
// busy machine, and `moga serve` answers everything from one thread: after each note its frame was encoded there, and a
// person who deleted another one meanwhile waited for it (#2764). A worker of its own encodes one picture and ends, its
// memory with it. One picture at a time: they are kept after the fact, and nobody waits for them. As in ops/png-work.ts
// the worker's code is sent as source, so the bundled CLI needs no second file; where no worker starts (a browser tab)
// the picture is encoded here.
import type { EncodeOptions } from '@jsquash/webp/meta.js';
import { holdMemory } from './memory-lease.ts';
import { encodeWebpLossless, LOSSLESS } from './webp.ts';

type Picture = { rgba: Uint8Array; width: number; height: number };
type Said = { out?: Uint8Array; error?: string };
/** What encoding one holds at its peak: the pixels, their copy in the encoder, and its work. */
const BYTES_A_PIXEL = 48;

/** Runs in the worker from its source text, so it names only its arguments. */
async function worker(at: { codec: string; utils: string; meta: string; wasm: string }, options: Partial<EncodeOptions>) {
  const { parentPort, workerData } = process.getBuiltinModule('node:worker_threads');
  const { rgba, width, height } = workerData as Picture;
  try {
    const [{ default: codec }, { initEmscriptenModule }, { defaultOptions }] = await Promise.all([import(at.codec), import(at.utils), import(at.meta)]);
    const wasm = await WebAssembly.compile(process.getBuiltinModule('node:fs').readFileSync(at.wasm));
    const got = (await initEmscriptenModule(codec, wasm)).encode(rgba, width, height, { ...defaultOptions, ...options });
    if (!got) throw new Error('Encoding error.');
    parentPort!.postMessage({ out: new Uint8Array(got) });
  } catch (e) {
    parentPort!.postMessage({ error: (e as Error).message });
  }
}

/** Encoded by a worker; undefined where none starts. */
function there(p: Picture): Promise<Uint8Array> | undefined {
  try {
    const { Worker } = process.getBuiltinModule('node:worker_threads');
    const url = (m: string) => import.meta.resolve(`@jsquash/webp/${m}`);
    const at = {
      codec: url('codec/enc/webp_enc_simd.js'),
      utils: url('utils.js'),
      meta: url('meta.js'),
      wasm: process.getBuiltinModule('node:url').fileURLToPath(url('codec/enc/webp_enc_simd.wasm')),
    };
    // sched: asked via memory; losslessWebp counts what it takes until it ends
    const w = new Worker(`(${worker})(${JSON.stringify(at)}, ${JSON.stringify(LOSSLESS)})`, { eval: true, workerData: p });
    return new Promise((done, fail) => {
      let said: Said = { error: 'the WebP worker ended early' };
      w.on('message', (m: Said) => {
        said = m;
        void w.terminate();
      });
      w.on('error', fail);
      // answered once it is gone, its memory with it
      w.on('exit', () => (said.out ? done(said.out) : fail(new Error(said.error))));
    });
  } catch {
    // no threads (the web version)
  }
}

let last: Promise<unknown> = Promise.resolve();
/** RGBA pixels as a lossless WebP (ops/webp.ts encodeWebpLossless), encoded beside the server after those asked before. */
export function losslessWebp(rgba: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  const mine = last.then(async () => {
    // counted while it runs, so others know; with no room it is made all the same, since the picture is wanted
    const release = holdMemory((width * height * BYTES_A_PIXEL) / 2 ** 30, { ask: false });
    try {
      return await (there({ rgba, width, height }) ?? encodeWebpLossless(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length), width, height));
    } finally {
      release?.();
    }
  });
  last = mine.catch(() => {});
  return mine;
}
