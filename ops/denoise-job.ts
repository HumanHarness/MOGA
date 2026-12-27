// Taking a sound's noise out as a job (docs/decisions/media.md#denoise, docs/decisions/resources.md): moga-denoise
// (engine/denoise) in a process of its own, below the Studio in priority, on the threads and memory it is lent.
//
// Who waits on it decides how it is lent them:
//   asked  a render, an export's mix or the loudness meter needs the sound now: it borrows memory at once, as part of
//          that work, and takes no place in the heavy-job queue (a render holds that queue, so waiting in it there
//          would wait for itself)
//   later  a preview plays the sound as recorded meanwhile (ops/stage-server.ts /sound): it takes a `later` place in the
//          queue proxies, transcriptions and exports share (ops/proxy-jobs.ts), so it never starts during a render or a
//          gesture or beside other heavy work, never makes one wait, and
//          gives its memory back when a more pressing borrowing asks: it stops after the block it is on, and the next
//          run picks up from there (the program keeps its finished blocks)
// Both run the program on the two threads a job of that queue is counted for; how many is the caller's to say, never
// the program's (#2103 will size it from the device's share).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SoundEffect } from '../core/sound-effect.ts';
import { log, logError } from '../core/log.ts';
import { denoiseBinary, denoiseModel, denoiseOf, denoisedPath, onDenoiseWanted, type Denoise } from './denoise.ts';
import { engineMissing } from './engine-package.ts';
import { addedToClip } from './footage-cache.ts';
import { holdMemory, nextTry, type MemoryClass } from './memory-lease.ts';
import { holdPlace } from './proxy-jobs.ts';
import { conformSound, type Conformed } from './sound-conform.ts';

/** What a run takes at its peak, in GiB: two threads, each a model and a few seconds of sound (measured: 72 MB for
 * DeepFilterNet3 on two threads, 14 MB for RNNoise). */
// sched: asked via memory
const DENOISE_GIB = 0.1;
/** Threads a run is given: what a job in the heavy-job queue is counted for (ops/proxy-jobs.ts). */
const THREADS = 2;
/** How long a refused borrowing waits before it asks again. */
const RETRY_MS = 250;

export type DenoiseClass = Extract<MemoryClass, 'asked' | 'later'>;

type Job = { run: Promise<Conformed>; cls: DenoiseClass; /** aborted when a render comes to need it */ asked: AbortController };
const making = new Map<string, Job>();

/** The samples a sound is mixed from by a render or a meter: its file conformed, and with its noise taken out when its
 * first effect is a `<Denoise>`, worked out now if it was not already, and kept. */
export async function soundSamples(dir: string, file: string, effects?: readonly SoundEffect[]): Promise<Conformed> {
  return denoised(dir, file, denoiseOf(effects), { class: 'asked' });
}

/** The conformed sound `file` with `d`'s noise taken out (none: as conformed), worked out the first time. One run a
 * file: a second asking waits on the first, and one asked for while a preview's runs is not started again. */
export async function denoised(dir: string, file: string, d: Denoise | null, o: { class: DenoiseClass; signal?: AbortSignal }): Promise<Conformed> {
  const c = await conformSound(dir, file, o.signal);
  if (!d || c.frames === 0) return c;
  const out = denoisedPath(c, d);
  if (fs.existsSync(out)) return { ...c, file: out };
  const running = making.get(out);
  if (running) {
    // a render waits on a preview's run, which from then on is the render's: it stops waiting for a place in the queue
    // (the render holds it) and gives nothing back
    if (o.class === 'asked' && running.cls === 'later') {
      running.cls = 'asked';
      running.asked.abort();
    }
    return running.run;
  }
  const job: Job = { cls: o.class, run: null as unknown as Promise<Conformed>, asked: new AbortController() };
  job.run = (async () => {
    if (!fs.existsSync(denoiseBinary())) throw new Error(engineMissing('moga-denoise'));
    const args = [d.model, String(d.reduce), c.file, out];
    // fetched before it is lent anything: a download is the network's work, not the computer's
    if (d.model === 'deepFilterNet3') args.push(await denoiseModel(o.signal ? { signal: o.signal } : {}));
    args.push(`--threads=${THREADS}`);
    const t0 = performance.now();
    while (!(await lent(job, args, o.signal))) o.signal?.throwIfAborted();
    addedToClip(path.dirname(out), fs.statSync(out).size);
    log('info', 'denoise.done', { data: { model: d.model, seconds: c.frames / c.rate, ms: Math.round(performance.now() - t0), class: job.cls } });
    return { ...c, file: out };
  })().finally(() => making.delete(out));
  making.set(out, job);
  return job.run;
}

/** One run of the program while it is lent its memory (and, for a preview, its place in the queue): true once the
 * sound is whole, false when it gave back what it was lent before the end and goes on later. */
async function lent(job: Job, args: string[], signal?: AbortSignal): Promise<boolean> {
  let leave = () => {};
  if (job.cls === 'later') {
    try {
      // nobody waits on it (the preview plays the sound as recorded), so it is work for later: it waits for an export
      // and never holds a place one waits for (#3041)
      leave = await holdPlace({
        gib: DENOISE_GIB,
        class: 'later',
        signal: signal ? AbortSignal.any([signal, job.asked.signal]) : job.asked.signal,
      });
    } catch (e) {
      // a render needs it now: lent again as the render's
      if (job.asked.signal.aborted && !signal?.aborted) return false;
      throw e;
    }
  }
  let stop: (() => void) | undefined;
  let gaveBack = false;
  let release: (() => void) | undefined;
  try {
    // sched: asked via memory
    for (;;) {
      release = holdMemory(DENOISE_GIB, {
        class: job.cls,
        // a more pressing borrowing needs the room: stop, keeping the blocks done, and go on later (unless a render has
        // come to wait on it meanwhile)
        ...(job.cls === 'later' ? { giveBack: () => job.cls === 'later' && ((gaveBack = true), stop?.()) } : {}),
      });
      if (release) break;
      signal?.throwIfAborted();
      await nextTry(RETRY_MS, signal);
    }
    await new Promise<void>((resolve, reject) => {
      // sched: asked via memory
      const child = spawn(denoiseBinary(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
      // below the Studio, as the program's own threads lower themselves (engine/cpu)
      try {
        if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        // a system may refuse it; the program's threads still lower themselves
      }
      stop = () => child.kill();
      const abort = () => child.kill();
      signal?.addEventListener('abort', abort, { once: true });
      let err = '';
      child.stdout.resume();
      child.stderr.on('data', (b: Buffer) => (err = (err + b.toString()).slice(-4096)));
      child.on('error', reject);
      child.on('close', (code) => {
        signal?.removeEventListener('abort', abort);
        if (gaveBack || signal?.aborted) resolve();
        else if (code) reject(new Error(`moga-denoise: ${err.trim() || `exit ${code}`}`));
        else resolve();
      });
    });
    signal?.throwIfAborted();
    if (gaveBack) log('info', 'denoise.gave-back', {});
    return !gaveBack;
  } finally {
    release?.();
    leave();
  }
}

// a preview's ask, heard from the stage server (DP2), which plays the sound as recorded meanwhile
onDenoiseWanted((dir, file, d) => {
  denoised(dir, file, d, { class: 'later' }).catch((e) => logError('denoise.failed', e, { data: { file: path.basename(file), model: d.model } }));
});
