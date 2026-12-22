// The moga-format Wasm with the compiler and OpenColorIO (engine/format/dist/full, features `compile` and `ocio`):
// what ops/tsx-compile.ts compiles TSX compositions with and ops/colour-config.ts reads colour configurations with.
// It (2.6 MB) is loaded on the first call, so what only reads, prints and syncs (ops/format-load.ts) never carries it:
// the web version fetches it as its own chunk then, and the Hub's Worker leaves it out (hub/engine/build.ts swaps in
// hub/engine/format-full.ts).
export type Full = typeof import('../engine/format/dist/full/moga_format.js');
let full: Promise<Full> | undefined;
/** The module, loaded once. */
export const load = () =>
  (full ??= Promise.all([import('../engine/format/dist/full/moga_format.js'), import('../engine/format/dist/full/moga_format_bytes.js')]).then(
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
