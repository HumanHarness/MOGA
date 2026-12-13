// The moga-format Wasm (engine/format/dist, ops/tsx-parse.ts) made ready in Node: its bytes are carried in a module,
// so it is ready as soon as this file is imported, in a bundle too. The web version aliases this file to
// web/src/node/format-load.ts, which loads the bytes only when a project's sync starts.
import { initSync } from '../engine/format/dist/moga_format.js';
import bytes from '../engine/format/dist/moga_format_bytes.js';

initSync({ module: Buffer.from(bytes, 'base64') });

export const formatReady = () => true;
export const loadFormat = async (): Promise<void> => {};
