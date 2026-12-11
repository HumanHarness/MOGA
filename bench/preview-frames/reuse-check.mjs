// node bench/preview-frames/reuse-check.mjs [frames]: what a frame preview bake spends confirming frames it already
// has, reading and decoding each (readFrame) against checking that it is present (framePresent), on 1080p frames of
// natural-looking noise (a grainy picture compresses about as badly as real footage).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodeFrame, framePresent, readFrame } from '../../ops/preview-rgba.ts';
const n = Number(process.argv[2] ?? 60);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-reuse-'));
const [w, h] = [1920, 1080];
const files = [];
let seed = 1;
for (let i = 0; i < n; i++) {
  const px = Buffer.alloc(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    const grain = (seed >>> 24) & 31;
    const v = ((p % w) * 255) / w;
    px[p * 4] = v + grain;
    px[p * 4 + 1] = ((p / w) * 255) / h + grain;
    px[p * 4 + 2] = 128 + grain;
    px[p * 4 + 3] = 255;
  }
  const file = path.join(dir, i + '.rgba.z');
  fs.writeFileSync(file, await encodeFrame(file, px, w));
  files.push(file);
}
const size = w * h * 4;
const time = async (f) => {
  const t = [];
  for (let r = 0; r < 5; r++) {
    const s = performance.now();
    for (let i = 0; i < files.length; i += 8) await Promise.all(files.slice(i, i + 8).map(f));
    t.push(performance.now() - s);
  }
  return +t.sort((a, b) => a - b)[2].toFixed(1);
};
const mib = files.reduce((s, f) => s + fs.statSync(f).size, 0) / 2 ** 20;
console.log(
  JSON.stringify({ frames: n, mib: +mib.toFixed(1), readMs: await time((f) => readFrame(f, size, true)), presentMs: await time((f) => framePresent(f, size)) }),
);
fs.rmSync(dir, { recursive: true, force: true });
