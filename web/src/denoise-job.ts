// ops/denoise-job.ts in the tab: a sound's noise taken out by the denoiser's Wasm build (engine/denoise/pkg) in a
// worker of its own (denoise-worker.ts), a block at a time as the desktop's program does, so the tab hears what an
// export from the desktop hears. A tab has no processes or proxies to share the computer with, so there are no
// accounts to borrow from: one sound is worked out at a time, in the order asked. The conformed sound is read a second
// at a time from browser storage and what comes out is written there as it comes (store.ts writeInStorage), so a long
// recording is never held whole; the worker holds the model and a second of sound, and is let go once idle. The model's
// files are kept in the browser's cache (Cache Storage, `moga-denoise`), fetched once from MOGA's copy and checked.
import { Buffer } from 'buffer';
import fs from 'node:fs';
import path from 'node:path';
import type { SoundEffect } from '../../core/sound-effect.ts';
import { log, logError } from '../../core/log.ts';
import { DENOISE_MODEL, denoiseOf, denoisedPath, onDenoiseWanted, untar, type Denoise } from '../../ops/denoise.ts';
import { download } from '../../ops/download.ts';
import { addedToClip } from '../../ops/footage-cache.ts';
import { conformSound, FRAME_BYTES, RATE, type Conformed } from '../../ops/sound-conform.ts';
import type { DenoiseAnswer, DenoiseAsk } from './denoise-worker.ts';
import { writeInStorage } from './store.ts';

export type DenoiseClass = 'asked' | 'later';

/** How long the worker is kept once nothing is asked of it: its model and runtime are tens of MB. */
const IDLE_MS = 60_000;

/** As on the desktop: a render's or a meter's samples, with the noise taken out when the first effect asks. */
export async function soundSamples(dir: string, file: string, effects?: readonly SoundEffect[]): Promise<Conformed> {
  return denoised(dir, file, denoiseOf(effects), { class: 'asked' });
}

const making = new Map<string, Promise<Conformed>>();
/** Sounds are worked out one after another: the worker runs one block at a time. */
let queue: Promise<unknown> = Promise.resolve();

/** The conformed sound `file` with `d`'s noise taken out (none: as conformed), worked out the first time. */
export async function denoised(dir: string, file: string, d: Denoise | null, o: { class: DenoiseClass; signal?: AbortSignal }): Promise<Conformed> {
  const c = await conformSound(dir, file);
  if (!d || c.frames === 0) return c;
  const out = denoisedPath(c, d);
  if (fs.existsSync(out)) return { ...c, file: out };
  let run = making.get(out);
  if (!run) {
    const next = queue.then(async () => {
      o.signal?.throwIfAborted();
      const t0 = performance.now();
      await taken(c, d, out, o.signal);
      addedToClip(path.dirname(out), fs.statSync(out).size);
      log('info', 'denoise.done', { data: { model: d.model, seconds: c.frames / c.rate, ms: Math.round(performance.now() - t0), class: o.class, web: true } });
      return { ...c, file: out };
    });
    queue = next.catch(() => {});
    run = next.finally(() => making.delete(out));
    making.set(out, run);
  }
  return run;
}

/** `c`'s noise taken out into `out`, block by block. */
async function taken(c: Conformed, d: Denoise, out: string, signal?: AbortSignal) {
  const w = worker();
  try {
    await w.ask({ op: 'model', model: d.model, ...(d.model === 'deepFilterNet3' ? { files: await modelFiles(signal) } : {}) });
    const { blocks } = await w.ask({ op: 'plan', total: c.frames });
    const fd = fs.openSync(c.file, 'r');
    try {
      await writeInStorage(out, async (put) => {
        for (const [k, b] of blocks!.entries()) {
          // both channels the same throughout (a mono recording conformed to stereo): the model runs once for both
          let same = true;
          for (const pcm of seconds(fd, b.from, b.to)) same &&= sameChannels(pcm);
          const { start } = await w.ask({ op: 'block', model: d.model, reduce: d.reduce, k, total: c.frames, same });
          let at = start! * 4;
          const own = (x: Float32Array) => {
            put(new Uint8Array(x.buffer, x.byteOffset, x.byteLength), at);
            at += x.byteLength;
          };
          for (const pcm of seconds(fd, b.from, b.to)) {
            signal?.throwIfAborted();
            own((await w.ask({ op: 'push', pcm }, [pcm.buffer])).own!);
          }
          const end = await w.ask({ op: 'finish' });
          own(end.own!);
          if (end.head) put(new Uint8Array(end.head.buffer, end.head.byteOffset, end.head.byteLength), b.at * FRAME_BYTES);
        }
      });
    } finally {
      fs.closeSync(fd);
    }
  } finally {
    w.done();
  }
}

/** Frames [from, to) of an open conformed sound, a second at a time, each in a buffer of its own to hand over. */
function* seconds(fd: number, from: number, to: number): Generator<Float32Array> {
  for (let a = from; a < to; a += RATE) {
    const n = Math.min(RATE, to - a) * FRAME_BYTES;
    const b = new Uint8Array(n);
    let got = 0;
    while (got < n) {
      const r = fs.readSync(fd, b, got, n - got, a * FRAME_BYTES + got);
      if (r <= 0) throw new Error('the conformed sound is shorter than it says');
      got += r;
    }
    yield new Float32Array(b.buffer);
  }
}

/** Whether both channels are the same, bit for bit (the Rust's same_channels). */
function sameChannels(pcm: Float32Array): boolean {
  const u = new Uint32Array(pcm.buffer, pcm.byteOffset, pcm.length);
  for (let i = 0; i + 1 < u.length; i += 2) if (u[i] !== u[i + 1]) return false;
  return true;
}

type Denoiser = { ask(a: DenoiseAsk, moved?: Transferable[]): Promise<DenoiseAnswer>; done(): void };
let live: { w: Worker; asks: number; idle?: ReturnType<typeof setTimeout> } | null = null;
const waiting = new Map<number, { resolve: (a: DenoiseAnswer) => void; reject: (e: Error) => void }>();
let nextId = 0;

/** The denoiser's worker, started the first time and let go a while after its last run. */
function worker(): Denoiser {
  if (!live) {
    // sched: exempt the tab has no accounts (ops/memory-lease.ts is the desktop's); one run at a time, let go when idle
    const w = new Worker(new URL('./denoise-worker.ts', import.meta.url), { type: 'module', name: 'moga-denoise' });
    w.onmessage = (e: MessageEvent<{ id: number; got?: DenoiseAnswer; error?: string }>) => {
      const p = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error !== undefined) p?.reject(new Error(`denoise: ${e.data.error}`));
      else p?.resolve(e.data.got!);
    };
    w.onerror = (e) => {
      for (const p of waiting.values()) p.reject(new Error(`denoise: ${e.message || 'its worker failed'}`));
      waiting.clear();
      w.terminate();
      if (live?.w === w) live = null;
    };
    live = { w, asks: 0 };
  }
  const l = live;
  clearTimeout(l.idle);
  l.asks++;
  return {
    ask: (ask, moved = []) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, { resolve, reject });
        l.w.postMessage({ id, ask }, moved);
      }),
    done: () => {
      if (--l.asks > 0) return;
      l.idle = setTimeout(() => {
        if (live === l && l.asks === 0) {
          l.w.terminate();
          live = null;
        }
      }, IDLE_MS);
    },
  };
}

const CACHE = 'moga-denoise';
const keyOf = (name: string) => `${location.origin}/denoise/${DENOISE_MODEL.sha256}/${name}`;

/** DeepFilterNet3's four files (config.ini, enc.onnx, erb_dec.onnx, df_dec.onnx), from the cache, or fetched once (the
 * same download every other file takes, ops/download.ts: listed, resumed, its sha256 checked) and kept there. */
async function modelFiles(signal?: AbortSignal): Promise<[Uint8Array, Uint8Array, Uint8Array, Uint8Array]> {
  const cache = await caches.open(CACHE);
  const kept = await Promise.all(DENOISE_MODEL.files.map((f) => cache.match(keyOf(f))));
  if (kept.every(Boolean))
    return (await Promise.all(kept.map(async (r) => new Uint8Array(await r!.arrayBuffer())))) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  const tgz = await download(DENOISE_MODEL.url, {
    label: 'DeepFilterNet3',
    size: DENOISE_MODEL.size,
    sha256: DENOISE_MODEL.sha256,
    key: 'denoise-dfn3',
    ...(signal ? { signal } : {}),
  });
  const tar = Buffer.from(await new Response(new Blob([tgz as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const byName = new Map(untar(tar).map(([name, bytes]) => [path.basename(name), new Uint8Array(bytes)]));
  const files = DENOISE_MODEL.files.map((f) => {
    const b = byName.get(f);
    if (!b) throw new Error(`${DENOISE_MODEL.name} has no ${f}`);
    return b;
  });
  await Promise.all(files.map((b, i) => cache.put(keyOf(DENOISE_MODEL.files[i]!), new Response(b as Uint8Array<ArrayBuffer>))));
  return files as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
}

// a preview's ask, heard from the stage server, which plays the sound as recorded meanwhile
onDenoiseWanted((dir, file, d) => {
  denoised(dir, file, d, { class: 'later' }).catch((e) => logError('denoise.failed', e, { data: { file: path.basename(file), model: d.model } }));
});
