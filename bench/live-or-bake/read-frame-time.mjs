// Node's readFrame (ops/preview-rgba.ts) one frame after another, as section H measures it for MOG2 against the format
// before it: heavy node bench/live-or-bake/read-frame-time.mjs <repo> <dir with film.txt and frames.txt> worker|inline
// <repo> is the checkout whose ops/ reads the frames (a MOG2 one or one before). "worker" decodes on ops/frame-decode.ts's
// worker thread, as the stage server does; "inline" makes starting a worker fail, so every frame decodes on this
// thread, the path the web version takes. Each frame is awaited before the next is read. Prints one JSON line.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const [repo, dirArg, mode = 'worker'] = process.argv.slice(2);
const dir = path.resolve(dirArg);
const [width, height] = fs.readFileSync(path.join(dir, 'film.txt'), 'utf8').trim().split(/\s+/).map(Number);
const files = fs.readFileSync(path.join(dir, 'frames.txt'), 'utf8').trim().split('\n');
if (mode === 'inline')
  createRequire(import.meta.url)('node:worker_threads').Worker = function () {
    throw new Error('no workers in this run');
  };
const { readFrame } = await import(path.resolve(repo, 'ops/preview-rgba.ts'));
const size = width * height * 4;
const ms = [];
let bytes = 0;
// one frame first, not counted: starts the worker or loads the hash
await readFrame(files[0], size);
for (const f of files) {
  const t = performance.now();
  const px = await readFrame(f, size);
  ms.push(performance.now() - t);
  if (!px || px.length !== size) throw new Error(`no frame from ${f}`);
  bytes += fs.statSync(f).size;
}
const s = [...ms].sort((a, b) => a - b);
const q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
console.log(JSON.stringify({ dir: path.basename(dir), mode, frames: ms.length, medianMs: q(0.5), p95Ms: q(0.95), meanBytes: Math.round(bytes / ms.length) }));
process.exit(0);
