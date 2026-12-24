// ops/format-full.ts in the web version (web/vite.config.ts aliases it here): the moga-format Wasm with the compiler and
// OpenColorIO, fetched as its own chunk on the first call.
import type { Full } from '../../../ops/format-full.ts';

let full: Promise<Full> | undefined;
/** The module, loaded once. */
export const load = () =>
  (full ??= Promise.all([import('../../../engine/format/dist/full/moga_format.js'), import('../../../engine/format/dist/full/moga_format_bytes.js')]).then(
    async ([m, bytes]) => {
      // a plain loop, and compiled off this thread: every other request of `moga serve` waits for what runs here, and
      // Uint8Array.from with a callback takes over 100 ms for this many bytes
      const text = atob(bytes.default);
      const wasm = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) wasm[i] = text.charCodeAt(i);
      m.initSync({ module: await WebAssembly.compile(wasm) });
      return m;
    },
  ));
