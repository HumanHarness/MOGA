// ops/speech/runtime.ts in the tab: onnxruntime-web's CPU build (no WebGPU code, so the page fetches the smaller
// .wasm), its .wasm emitted with the site's assets and fetched only when something is first transcribed. Threads only
// where the page may share memory (cross-origin isolated); one otherwise.
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

export type Ort = typeof import('onnxruntime-web');

let loaded: Promise<Ort> | null = null;

export function onnx(): Promise<Ort> {
  loaded ??= import('onnxruntime-web/wasm').then((ort) => {
    ort.env.logLevel = 'error';
    ort.env.wasm.wasmPaths = { wasm };
    ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, navigator.hardwareConcurrency || 1)) : 1;
    return ort as unknown as Ort;
  });
  return loaded;
}
