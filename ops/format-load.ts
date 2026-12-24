// The moga-format Wasm (engine/format/dist, ops/tsx-parse.ts) in Node: read from its file at the first use, so a process
// that reads no TSX never compiles it, and no JavaScript carries its bytes: V8 keeps a source and each string in it for
// as long as the process runs. The web version aliases this file to web/src/node/format-load.ts, which loads the bytes
// only when a project's sync starts; the Hub's Worker swaps in hub/engine/format-load.ts.
import fs from 'node:fs';
import path from 'node:path';
import { initSync } from '../engine/format/dist/moga_format.js';

let ready = false;

/** Whether the module can be called; in Node this loads it. */
export function formatReady(): boolean {
  if (!ready) {
    initSync({ module: fs.readFileSync(path.resolve(import.meta.dirname, '../engine/format/dist/moga_format.wasm')) });
    ready = true;
  }
  return ready;
}
export const loadFormat = async (): Promise<void> => {
  formatReady();
};
