// The browser's film before its encoder (runtime/engine-export.ts): the 10-bit planes the engine reads back as
// WebCodecs takes them, the name of an H.265 encoder that keeps 10 bits, a transparent film's planes and a part cut out. The planes themselves are held to the
// desktop's in engine/tests/planes.rs, the 8-bit film in web-engine-draw.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutPlanes, i420a, i420p10, main10 } from '../runtime/engine-export.ts';

test('10-bit planes keep every value, with Cb and Cr each in a plane of its own', () => {
  const [w, h] = [4, 2];
  const y = [64, 940, 1, 1023, 512, 100, 200, 300];
  const chroma = [
    [960, 64],
    [512, 700],
  ];
  // the value in the top 10 bits of a word, in bytes that do not start on a word of their buffer's
  const words = Uint16Array.from([...y, ...chroma.flat()], (v) => v << 6);
  const bytes = new Uint8Array(words.byteLength + 1);
  bytes.set(new Uint8Array(words.buffer), 1);
  const out = i420p10(bytes.subarray(1), w, h);
  assert.deepEqual([...new Uint16Array(out.buffer)], [...y, ...chroma.map((c) => c[0]), ...chroma.map((c) => c[1])]);
});

test('an HDR film asks for HEVC Main 10, at a level its size and rate fit', () => {
  const level = (w: number, h: number, bits: number) => +/^hvc1\.2\.4\.L(\d+)\.B0$/.exec(main10(w, h, bits))![1]!;
  assert.ok(level(1920, 1080, 6e6) < level(3840, 2160, 24e6));
  assert.ok(level(3840, 2160, 24e6) < level(3840, 2160, 39e6));
  assert.ok(level(3840, 2160, 39e6) < level(7680, 4320, 90e6));
});

test('a transparent frame keeps its colours whatever its alpha, and an edge takes none of the clear pixels beside it', () => {
  const [w, h] = [4, 2];
  const whole = { x: 0, y: 0, w, h };
  // premultiplied, as the engine reads a frame back: the left block yellow, the right one yellow above clear
  const frame = (alphas: number[]) => new Uint8Array(alphas.flatMap((a) => [a, Math.round(a * 0.8), 0, a]));
  const opaque = i420a(frame(Array(8).fill(255)), w, whole);
  const alphas = [255, 128, 255, 200, 64, 255, 0, 0];
  const film = i420a(frame(alphas), w, whole);
  assert.equal(film.length, w * h * 2.5);
  assert.deepEqual([...film.subarray(12)], alphas);
  alphas.forEach((a, k) => a && assert.ok(Math.abs(film[k]! - opaque[k]!) <= 1, `luma at alpha ${a}: ${film[k]}, opaque ${opaque[k]}`));
  for (let k = 8; k < 12; k++) assert.ok(Math.abs(film[k]! - opaque[k]!) <= 1, `chroma ${film[k]}, opaque ${opaque[k]}`);
  assert.deepEqual(
    [...i420a(frame(alphas), w, { x: 2, y: 0, w: 2, h: 2 })],
    [2, 3, 6, 7, 9, 11, 14, 15, 18, 19].map((k) => film[k]),
  );
});

test('a part cut from a frame has the same luma and chroma it had in the whole', () => {
  const [w, h] = [6, 4];
  const planes = Uint8Array.from({ length: (w * h * 3) / 2 }, (_, k) => k);
  // rows 2 and 3 from column 2, and the chroma row they share
  const part = [14, 15, 16, 17, 20, 21, 22, 23, 32, 33, 34, 35];
  assert.deepEqual([...cutPlanes(planes, w, h, { x: 2, y: 2, w: 4, h: 2 }, 1)], part);
  const words = Uint16Array.from(planes, (v) => v << 6);
  const cut = cutPlanes(new Uint8Array(words.buffer), w, h, { x: 2, y: 2, w: 4, h: 2 }, 2);
  assert.deepEqual(
    [...new Uint16Array(cut.buffer)],
    part.map((v) => v << 6),
  );
});
