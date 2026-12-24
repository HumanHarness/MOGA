// The moga-format Wasm with the compiler and OpenColorIO (engine/format/dist/full, features `compile` and `ocio`):
// what ops/tsx-compile.ts compiles TSX compositions with and ops/colour-config.ts reads colour configurations with.
// It (3.6 MB) is read from its file on the first call, so what only reads, prints and syncs (ops/format-load.ts) never
// loads it. The web version fetches it as its own chunk then (web/src/node/format-full.ts), and the Hub's Worker leaves
// it out (hub/engine/build.ts swaps in hub/engine/format-full.ts).
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type Full = typeof import('../engine/format/dist/full/moga_format.js');
let full: Promise<Full> | undefined;
/** The module, loaded once; compiled off this thread, since every other request of `moga serve` waits for what runs here. */
export const load = () =>
  (full ??= Promise.all([
    import('../engine/format/dist/full/moga_format.js'),
    readFile(path.resolve(import.meta.dirname, '../engine/format/dist/full/moga_format.wasm')),
  ]).then(async ([m, bytes]) => {
    m.initSync({ module: await WebAssembly.compile(bytes) });
    return m;
  }));
