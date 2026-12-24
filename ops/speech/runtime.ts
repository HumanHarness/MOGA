// The ONNX runtime the speech models run on (#1871): onnxruntime-web, the same WebAssembly build in Node (the desktop
// app's MOGA, the CLI) and in the browser tab, so both surfaces run one implementation and get the same words. It is
// loaded the first time a model is, not with the operations. Threads: up to four on the desktop, within a heavy job's
// share of the cores (ops/speech-job.ts `speechThreads`); in a tab, one, as the page is not cross-origin
// isolated, so several readers run beside each other instead (web/src/speech-job.ts).
import os from 'node:os';

export type Ort = typeof import('onnxruntime-web');

/** Threads a speech process reads on: what ops/speech-job.ts took for it from the device's cores (ops/cores.ts),
 * handed down as MOGA_SPEECH_THREADS, else four. */
const threads = (): number => {
  const given = Number(process.env.MOGA_SPEECH_THREADS);
  if (given >= 1) return Math.floor(given);
  // sched: asked via cores (a process started without its share: four at most, as before the account)
  const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : 1;
  return Math.max(1, Math.min(4, cores));
};

let loaded: Promise<Ort> | null = null;

export function onnx(): Promise<Ort> {
  loaded ??= import('onnxruntime-web').then((ort) => {
    ort.env.logLevel = 'error';
    ort.env.wasm.numThreads = threads();
    return ort;
  });
  return loaded;
}
