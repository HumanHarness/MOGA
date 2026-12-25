// ops/format-load.ts in the Hub's Worker (hub/engine/build.ts swaps it in): a Worker may not compile Wasm from bytes
// while it runs, so the moga-format Wasm is a module of its own beside the engine, which Cloudflare compiles when the
// Worker is uploaded ("rules" in hub/wrangler.jsonc).
import { initSync } from '../../engine/format/dist/moga_format.js';
import module from '../../engine/format/dist/moga_format.wasm';

initSync({ module });

export const formatReady = () => true;
export const loadFormat = async (): Promise<void> => {};
