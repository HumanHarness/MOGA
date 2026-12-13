import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Top row first, premultiplied RGBA8 in shader-facing sRGB.
const base = { w: 2, h: 2, pixels: [240, 0, 0, 255, 0, 120, 0, 128, 0, 0, 0, 0, 0, 0, 240, 255] };
const ink = { w: 1, h: 3, start: 2, end: 4, pixels: [0, 128, 128, 128, 0, 0, 0, 0, 192, 96, 0, 192] };
const clear = { w: 1, h: 1, pixels: [0, 0, 0, 0] };
const graph = new Map([
  ['base', base],
  ['ink', ink],
  ['over', { inputs: ['base', 'ink'] }],
]);
const w = 4,
  h = 3;

function bind(frame, sources = graph) {
  const stack = new Set();
  let bytes = w * h * 4;
  function visit(id) {
    if (stack.has(id)) throw Error('cycle ' + id);
    if (stack.size > 2) throw Error('one pass only');
    const t = sources.get(id);
    if (!t) throw Error('missing ' + id);
    if (t.inputs) {
      if (t.inputs.length !== 2) throw Error('expected two textures');
      stack.add(id);
      const inputs = t.inputs.map(visit);
      stack.delete(id);
      if (inputs.some(Array.isArray)) throw Error('one pass only');
      return inputs;
    }
    if (![t.w, t.h].every((n) => Number.isInteger(n) && n > 0 && n <= 4096)) throw Error('size');
    bytes += t.w * t.h * 4;
    if (bytes > 16 * 1024 ** 2) throw Error('budget');
    if (t.pixels.length !== t.w * t.h * 4) throw Error('RGBA length');
    if (t.pixels.some((n, i) => !Number.isInteger(n) || n < 0 || n > 255 || n > t.pixels[i | 3])) throw Error('premultiplied RGBA8');
    return frame < (t.start ?? 0) || frame >= (t.end ?? Infinity) ? clear : t;
  }
  return visit('over');
}

function sample(t, u, v) {
  const x = u * t.w - 0.5,
    y = (1 - v) * t.h - 0.5;
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const clamp = (n, size) => Math.max(0, Math.min(size - 1, n));
  const at = (a, b, k) => t.pixels[4 * (clamp(b, t.h) * t.w + clamp(a, t.w)) + k];
  const mix = (a, b, f) => a + (b - a) * f;
  return [0, 1, 2, 3].map((k) => {
    const row = (j) => mix(at(ix, j, k), at(ix + 1, j, k), x - ix);
    return mix(row(iy), row(iy + 1), y - iy);
  });
}

function draw(frame) {
  const inputs = bind(frame);
  return Array.from({ length: w * h }, (_, i) => {
    const u = ((i % w) + 0.5) / w,
      v = 1 - (Math.floor(i / w) + 0.5) / h;
    const [a, b] = inputs.map((t) => sample(t, u, v));
    return a.map((n, k) => Math.round(b[k] + n * (1 - b[3] / 255)));
  });
}

const expected = [
  [120, 128, 128, 255],
  [90, 143, 128, 239],
  [30, 173, 128, 208],
  [0, 188, 128, 192],
  [120, 0, 0, 128],
  [90, 15, 30, 144],
  [30, 45, 90, 176],
  [0, 60, 120, 192],
  [192, 96, 0, 192],
  [192, 96, 15, 208],
  [192, 96, 44, 239],
  [192, 96, 59, 255],
];
assert.deepEqual(draw(3), expected);
assert.deepEqual(draw(4), draw(1));
assert.deepEqual(draw(4)[0], [240, 0, 0, 255]);
assert.deepEqual(draw(4)[8], [0, 0, 0, 0]);
assert.deepEqual(draw(2), expected);
assert.deepEqual(sample(base, 0, 0), [0, 0, 0, 0]);
assert.deepEqual(sample(base, 1, 1), [0, 120, 0, 128]);
const reject = (replacement, pattern) => assert.throws(() => bind(2, new Map(graph).set('ink', replacement)), pattern);
reject(null, /missing ink/);
reject({ inputs: ['over', 'base'] }, /cycle over/);
reject({ inputs: ['ink', 'base'] }, /cycle ink/);
reject({ inputs: ['base', 'base', 'base'] }, /two textures/);
reject({ inputs: ['base', 'base'] }, /one pass only/);
reject({ ...ink, w: 4097 }, /size/);
reject({ ...ink, w: 2048, h: 2048 }, /budget/);
reject({ ...ink, pixels: [] }, /length/);
reject({ ...clear, pixels: [255, 0, 0, 0] }, /premultiplied/);

if (process.argv.includes('--html')) {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const data = { w, h, inputs: bind(2), expected: expected.flat(), frag: read('over.frag') };
  console.log(read('compare.html.in').replace('/*fixture*/', () => JSON.stringify(data)));
} else console.log('PASS CPU pixels, orientation, alpha, frame bounds, missing inputs, cycles and limits');
