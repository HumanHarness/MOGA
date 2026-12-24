// ops/format-load.ts in the Hub's Worker (hub/engine/build.ts swaps it in): a Worker has no disk to read the moga-format
// Wasm from, so its bytes are bundled.
import { initSync } from '../../engine/format/dist/moga_format.js';
import bytes from '../../engine/format/dist/moga_format_bytes.js';

initSync({ module: Buffer.from(bytes, 'base64') });

export const formatReady = () => true;
export const loadFormat = async (): Promise<void> => {};
