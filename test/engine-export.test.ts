// The browser's HDR film before its encoder (runtime/engine-export.ts): the 10-bit planes the engine reads back as
// WebCodecs takes them, and the name of an H.265 encoder that keeps 10 bits. The planes themselves are held to the
// desktop's in engine/tests/planes.rs, the 8-bit film in web-engine-draw.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { i420p10, main10 } from '../runtime/engine-export.ts';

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
