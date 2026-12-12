import fs from 'node:fs';
import zlib from 'node:zlib';
const w = await WebAssembly.instantiate(fs.readFileSync(process.argv[2]));
const x = w.instance.exports;
for (const f of process.argv.slice(3)) {
  let raw = fs.readFileSync(f);
  // "up" filter as MOG2 does: each row minus the row above
  const up = Buffer.from(raw);
  const row = 3840 * 4;
  for (let i = up.length - 1; i >= row; i--) up[i] = (raw[i] - raw[i - row]) & 255;
  for (const [name, src] of [
    ['raw', raw],
    ['up', up],
  ]) {
    const z = zlib.zstdCompressSync(src, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } });
    const pi = x.alloc_in(z.length);
    new Uint8Array(x.memory.buffer, pi, z.length).set(z);
    x.alloc_out(src.length);
    const t = (fn) => {
      fn();
      const s = performance.now();
      for (let i = 0; i < 10; i++) fn();
      return ((performance.now() - s) / 10).toFixed(1);
    };
    const tn = (() => {
      const s = performance.now();
      for (let i = 0; i < 10; i++) zlib.zstdDecompressSync(z);
      return ((performance.now() - s) / 10).toFixed(1);
    })();
    console.log(
      f.split('/').pop(),
      name,
      'MB',
      (z.length / 1e6).toFixed(2),
      'wasm-C ms',
      t(x.dec_c),
      'wasm-ruzstd ms',
      t(x.dec_rs),
      'node-native ms',
      tn,
      'xxh3 ms',
      t(x.hash),
    );
  }
}
