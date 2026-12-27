// The browser's film before its encoder (runtime/engine-export.ts): the 10-bit planes the engine reads back as
// WebCodecs takes them, the name of an H.265 encoder that keeps 10 bits, a transparent film's planes and a part cut out. The planes themselves are held to the
// desktop's in engine/tests/planes.rs, the 8-bit film in web-engine-draw.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutPlanes, i420a, i420p10, main10, writesMain10 } from '../runtime/engine-export.ts';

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

// what each browser was seen to do with a Main 10 film (Chrome 159 and WebKit on macOS 27), and one that writes it
test('a browser writes HDR only when a frame it encoded came out in 10 bits', async () => {
  // configurationVersion, the profile, then the bit depths over 8 at bytes 17 and 18, each with its reserved bits set
  const hvcC = (profile: number, depth: number) => {
    const b = new Uint8Array(23);
    b[0] = 1;
    b[1] = profile;
    b[17] = b[18] = 0xf8 | (depth - 8);
    return b;
  };
  const writes = async (o: { frame?: boolean; config?: boolean; out: Uint8Array }) => {
    let open = 0;
    class Frame {
      constructor() {
        if (o.frame === false) throw new TypeError('Type error');
        open++;
      }
      close() {
        open--;
      }
    }
    class Encoder {
      state = 'unconfigured';
      failed?: Error;
      init: VideoEncoderInit;
      constructor(init: VideoEncoderInit) {
        this.init = init;
        open++;
      }
      configure() {
        this.state = 'configured';
        if (o.config !== false) return;
        this.failed = new Error('Encoder creation error.');
      }
      encode() {}
      async flush() {
        if (this.failed) {
          this.close();
          throw this.failed;
        }
        this.init.output({} as EncodedVideoChunk, { decoderConfig: { codec: 'hvc1.2.4.L123.B0', description: o.out } });
      }
      close() {
        this.state = 'closed';
        open--;
      }
    }
    const g = globalThis as Record<string, unknown>;
    const before = [g.VideoFrame, g.VideoEncoder];
    [g.VideoFrame, g.VideoEncoder] = [Frame, Encoder];
    try {
      return await writesMain10(1280, 720);
    } finally {
      [g.VideoFrame, g.VideoEncoder] = before;
      assert.equal(open, 0, 'every frame and encoder is closed');
    }
  };
  assert.equal(await writes({ out: hvcC(2, 10) }), true);
  assert.equal(await writes({ out: hvcC(1, 8) }), false, 'it says Main 10 and writes 8-bit Main');
  assert.equal(await writes({ out: hvcC(2, 10), frame: false }), false, 'it takes no 10-bit frame');
  assert.equal(await writes({ out: hvcC(2, 10), config: false }), false, 'its encoder does not start');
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
