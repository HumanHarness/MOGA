// The moga-format Wasm with the compiler and OpenColorIO (engine/format/dist/full, features `compile` and `ocio`):
// what ops/tsx-compile.ts compiles TSX compositions with and ops/colour-config.ts reads colour configurations with.
// It (2.6 MB) is loaded on the first call, so what only reads, prints and syncs (ops/format-load.ts) never carries it:
// the web version fetches it as its own chunk then, and the Hub's Worker leaves it out (hub/engine/build.ts swaps in
// hub/engine/format-full.ts).
export type Full = typeof import('../engine/format/dist/full/moga_format.js');
let full: Promise<Full> | undefined;
/** The module, loaded once. */
export const load = () =>
  (full ??= Promise.all([import('../engine/format/dist/full/moga_format.js'), import('../engine/format/dist/full/moga_format_bytes.js')]).then(([m, bytes]) => {
    m.initSync({ module: Uint8Array.from(atob(bytes.default), (ch) => ch.charCodeAt(0)) });
    return m;
  }));
