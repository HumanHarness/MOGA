// ops/format-full.ts in the Hub's Worker (hub/engine/build.ts swaps it in): the module with the TSX compiler and
// OpenColorIO, compiled by Cloudflare when the Worker is uploaded (format-load.ts says why), and started on the first
// operation that compiles a composition.
import * as full from '../../engine/format/dist/full/moga_format.js';
import module from '../../engine/format/dist/full/moga_format.wasm';

let started = false;
export const load: typeof import('../../ops/format-full.ts').load = async () => {
  if (!started) full.initSync({ module });
  started = true;
  return full;
};
