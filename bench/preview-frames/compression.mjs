// Every candidate sees identical captured RGBA and starts afresh on each frame.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createHook } from 'node:async_hooks';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-frame-codecs-'));
process.once('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.MOGA_HOME = path.join(tmp, 'home');
process.env.MOGA_FRAME_PREVIEW = process.env.MOGA_CAPTURE_VIEWS = '1';
const { project, scenes, scales, bake, frame } = await import('./compression-fixture.mjs');
const { stopCapture } = await import('../../ops/capture-mac.ts');
const ctx = project(tmp);
const pack = promisify(zlib.zstdCompress);
const unpack = promisify(zlib.zstdDecompress);
const sweeps = {
  levels: [
    ['rgba', 1],
    ['rgba', -1],
    ['rgba', 2],
    ['rgba', 3],
    ['left', 1],
    ['up', 1],
    ['xor-up', 1],
    ['left', -1],
    ['up', -1],
  ],
  tune: [
    ['rgba', 1],
    ['rgba', 1, 128],
    ['rgba', 1, 512],
    ['rgba', 1, 1024],
    ['up', 1, 512],
    ['left', 1, 512],
    ['up', 2, 512],
    ['up', 1, 512, { strategy: 1 }],
    ['rgba', 1, 512, { strategy: 1 }],
  ],
  params: [
    ['rgba', 1],
    ['rgba', 1, 512],
    ['rgba', 2, 512],
    ['rgba', 3, 512],
    ...[15, 17, 19].map((hashLog) => ['rgba', 1, 512, { hashLog }]),
    ...[15, 17, 19].map((hashLog) => ['rgba', 1, 512, { hashLog, strategy: 2 }]),
  ],
  speed: [['rgba', 1], ['rgba', 2, 512], ['rgba', -2, 512], ...[1, -2, -3, -4, -8].map((level) => ['up', level, 512])],
};
const sweep = process.argv[2]?.replace(/^--/, '') ?? 'levels';
const candidates = sweeps[sweep];
assert.ok(candidates, 'choose levels, tune, params or speed');
function filter(bytes, width, mode, invert) {
  if (mode === 'rgba') return bytes;
  const src = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  const out = new Uint32Array(src.length);
  const stride = mode === 'left' ? 1 : width;
  out.set(src.subarray(0, stride));
  const ref = invert ? out : src;
  if (mode === 'xor-up') for (let i = stride; i < src.length; i++) out[i] = src[i] ^ ref[i - stride];
  else if (invert) for (let i = stride; i < src.length; i++) out[i] = src[i] + ref[i - stride];
  else for (let i = stride; i < src.length; i++) out[i] = src[i] - ref[i - stride];
  return Buffer.from(out.buffer);
}
// Count native callbacks outside the timed rounds on one real captured frame.
async function callbacks(bytes) {
  const packed = await pack(bytes, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 } });
  const counts = [];
  for (const chunkSize of [16 * 1024, 512 * 1024, bytes.length + 1]) {
    const handles = new Set();
    let count = 0;
    const hook = createHook({
      init(id, type) {
        if (type === 'ZLIB') handles.add(id);
      },
      before(id) {
        if (handles.has(id)) count++;
      },
    });
    hook.enable();
    try {
      assert.ok((await unpack(packed, { chunkSize, maxOutputLength: bytes.length })).equals(bytes));
    } finally {
      hook.disable();
    }
    counts.push({ chunkSize, count });
  }
  return counts;
}
function median(xs) {
  xs = xs.toSorted((a, b) => a - b);
  return +((xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2).toFixed(3);
}
const all = [];
try {
  const corpus = sweep === 'speed' ? scenes : scenes.filter((scene) => scene !== 'footage');
  for (const scene of corpus)
    for (const scale of scales) {
      const { part } = await bake(ctx, scene, scale);
      const input = [];
      for (const n of [1, 3, 5, 7]) input.push(await frame(ctx, part, n));
      const hashes = input.map((px) => createHash('sha256').update(px).digest('hex'));
      assert.equal(new Set(hashes).size, input.length);
      const rows = candidates.map(([mode, level, kib = 16, params = {}]) => ({ mode, level, kib, ...params, runs: [] }));
      for (let round = -1; round < 5; round++) {
        const order = rows.slice();
        if (round % 2) order.reverse();
        order.push(...order.splice(0, (round + 1) % order.length));
        for (const row of order) {
          let enc = [],
            dec = [],
            bytes = 0;
          for (const px of input) {
            const t = performance.now();
            const opts = { chunkSize: row.kib * 1024 };
            const packed = await pack(filter(px, part.width, row.mode, false), {
              ...opts,
              params: {
                [zlib.constants.ZSTD_c_compressionLevel]: row.level,
                ...(row.hashLog && { [zlib.constants.ZSTD_c_hashLog]: row.hashLog }),
                ...(row.strategy && { [zlib.constants.ZSTD_c_strategy]: row.strategy }),
              },
            });
            enc.push(performance.now() - t);
            bytes += packed.length + 32 + (row.mode === 'rgba' ? 0 : 8);
            const start = performance.now();
            const result = filter(await unpack(packed, { ...opts, maxOutputLength: px.length }), part.width, row.mode, true);
            dec.push(performance.now() - start);
            assert.ok(result.equals(px));
          }
          if (round >= 0) row.runs.push([median(enc), median(dec), bytes]);
        }
      }
      all.push({ scene, scale, hashes, callbacks: await callbacks(input[0]), rows });
      console.error(
        scene,
        scale,
        rows.map((r) => [r.mode, r.level, r.kib, ...[0, 1, 2].map((i) => median(r.runs.map((a) => a[i])))]),
      );
    }
  console.log(JSON.stringify(all));
} finally {
  stopCapture();
  await ctx.renderer.close();
}
