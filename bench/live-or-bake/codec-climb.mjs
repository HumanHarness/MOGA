// Node's side of section F: the same variants as codec/ (Rust) where Node can decode them itself, on the same sampled
// frames: heavy node bench/live-or-bake/codec-climb.mjs <bake-inputs run dir> [--every 15] > node.jsonl
// Predictors none / up (today's MUP1) / paeth, each chunk on its own; zstd levels -5…3 (Node has no LZ4, BLAKE3 or
// xxh3 built in, so those are Rust only). Per variant and frame: encode (predict + zstdCompressSync), bytes, decode on
// this thread (zstdDecompressSync + undo the predictor), and latency with the chunks' zstd on libuv's pool
// (zlib.zstdDecompress, UV_THREADPOOL_SIZE) and the predictor then undone here, as the stage server's worker would.
// Checksum: SHA-256 (OpenSSL) of today's payload. Every variant is checked to give back the exact pixels.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { quantile } from './projects.mjs';

const dir = path.resolve(process.argv[2]);
const every = Number(process.argv.includes('--every') ? process.argv[process.argv.indexOf('--every') + 1] : 15);
const [w, h] = fs.readFileSync(path.join(dir, 'film.txt'), 'utf8').trim().split(/\s+/).map(Number);
const size = w * h * 4;
const stride = w * 4;
const film = path.basename(dir);
const files = fs
  .readFileSync(path.join(dir, 'frames.txt'), 'utf8')
  .trim()
  .split('\n')
  .filter((_, i) => i % every === 0);
const { readFrame } = await import('../../ops/preview-rgba.ts');
const frames = [];
for (const f of files) frames.push({ px: Buffer.from(await readFrame(f, size)), bytes: fs.readFileSync(f) });
const med = (v) => quantile(v, 0.5);
const out = (o) => console.log(JSON.stringify({ lang: 'node', film, frame: [w, h], ...o }));

{
  const t = frames.map(({ bytes }) => {
    const s = performance.now();
    crypto.createHash('sha256').update(bytes.subarray(32)).digest();
    return performance.now() - s;
  });
  out({
    kind: 'checksum',
    hash: 'sha256',
    payloadBytes: Math.round(frames.reduce((n, f) => n + f.bytes.length - 32, 0) / frames.length),
    ms: med(t),
    p95: quantile(t, 0.95),
  });
}

const words = (b) => new Uint32Array(b.buffer, b.byteOffset, b.byteLength / 4);
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a),
    pb = Math.abs(p - b),
    pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
function predict(px, pred) {
  if (pred === 'none') return Buffer.from(px);
  const outb = Buffer.alloc(px.length);
  if (pred === 'up') {
    const s = words(px),
      d = words(outb),
      wpx = stride / 4;
    d.set(s.subarray(0, wpx));
    for (let i = wpx; i < s.length; i++) d[i] = (s[i] - s[i - wpx]) | 0;
    return outb;
  }
  for (let i = 0; i < px.length; i++) {
    const x = i % stride;
    const a = x >= 4 ? px[i - 4] : 0,
      b = i >= stride ? px[i - stride] : 0,
      c = i >= stride && x >= 4 ? px[i - stride - 4] : 0;
    outb[i] = (px[i] - paeth(a, b, c)) & 255;
  }
  return outb;
}
function unpredict(buf, pred) {
  if (pred === 'none') return;
  if (pred === 'up') {
    const d = words(buf),
      wpx = stride / 4;
    for (let i = wpx; i < d.length; i++) d[i] = (d[i] + d[i - wpx]) | 0;
    return;
  }
  for (let i = 0; i < buf.length; i++) {
    const x = i % stride;
    const a = x >= 4 ? buf[i - 4] : 0,
      b = i >= stride ? buf[i - stride] : 0,
      c = i >= stride && x >= 4 ? buf[i - stride - 4] : 0;
    buf[i] = (buf[i] + paeth(a, b, c)) & 255;
  }
}
const ranges = (chunks) => Array.from({ length: chunks }, (_, k) => [Math.floor((h * k) / chunks), Math.floor((h * (k + 1)) / chunks)]);
const level = (l) => ({ params: { [zlib.constants.ZSTD_c_compressionLevel]: l } });

for (const pred of ['up', 'paeth', 'none'])
  for (const lv of [-5, -4, -3, -2, -1, 1, 2, 3])
    for (const chunks of [1, 2, 4, 8]) {
      const enc = [],
        bytes = [],
        one = [],
        par = [];
      for (const [i, { px }] of frames.entries()) {
        let s = performance.now();
        const parts = ranges(chunks).map(([a, b]) => zlib.zstdCompressSync(predict(px.subarray(a * stride, b * stride), pred), level(lv)));
        enc.push(performance.now() - s);
        bytes.push(parts.reduce((n, p) => n + p.length, 0));
        // one thread
        s = performance.now();
        const back = Buffer.allocUnsafe(size);
        for (const [k, [a, b]] of ranges(chunks).entries()) {
          const piece = zlib.zstdDecompressSync(parts[k], { maxOutputLength: (b - a) * stride, chunkSize: (b - a) * stride + 1 });
          // aligned for the 32-bit predictor, as ops/frame-decode.ts copies it
          const dst = back.subarray(a * stride, b * stride);
          piece.copy(dst);
          unpredict(dst, pred);
        }
        one.push(performance.now() - s);
        if (i === 0 && !back.equals(px)) throw new Error(`${pred} ${lv} ${chunks}: pixels differ`);
        // chunks' zstd on libuv's pool, predictor undone here
        s = performance.now();
        const pieces = await Promise.all(
          ranges(chunks).map(
            ([a, b], k) =>
              new Promise((ok, fail) =>
                zlib.zstdDecompress(parts[k], { maxOutputLength: (b - a) * stride, chunkSize: (b - a) * stride + 1 }, (e, r) => (e ? fail(e) : ok(r))),
              ),
          ),
        );
        const back2 = Buffer.allocUnsafe(size);
        for (const [k, [a, b]] of ranges(chunks).entries()) {
          const dst = back2.subarray(a * stride, b * stride);
          pieces[k].copy(dst);
          unpredict(dst, pred);
        }
        par.push(performance.now() - s);
        if (i === 0 && !back2.equals(px)) throw new Error(`${pred} ${lv} ${chunks} (pool): pixels differ`);
      }
      out({
        kind: 'variant',
        frames: frames.length,
        pred,
        codec: 'zstd',
        level: lv,
        chunks,
        bytes: med(bytes),
        meanBytes: bytes.reduce((a, b) => a + b, 0) / bytes.length,
        encodeMs: med(enc),
        decodeMs: med(one),
        decodeP95: quantile(one, 0.95),
        latencyMs: med(par),
        latencyP95: quantile(par, 0.95),
      });
      console.error(`${film} ${pred} zstd ${lv} x${chunks}`);
    }
process.exit(0);
