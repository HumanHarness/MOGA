// The ONNX runtime the speech models run on (#1871): onnxruntime-web, the same WebAssembly build in Node (the desktop
// app's MOGA, the CLI) and in the browser tab, so both surfaces run one implementation and get the same words. It is
// loaded the first time a model is, not with the operations. Threads: up to four on the desktop; in a tab, as many as
// the page allows (one unless it is cross-origin isolated).
import os from 'node:os';

export type Ort = typeof import('onnxruntime-web');

let loaded: Promise<Ort> | null = null;

export function onnx(): Promise<Ort> {
  loaded ??= import('onnxruntime-web').then((ort) => {
    ort.env.logLevel = 'error';
    const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : 1;
    ort.env.wasm.numThreads = Math.max(1, Math.min(4, cores));
    return ort;
  });
  return loaded;
}
