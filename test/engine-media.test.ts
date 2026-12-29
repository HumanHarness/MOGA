import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mediaDriver } from '../runtime/engine-media.ts';

test('readback refuses incomplete pixels and planes but does not wait for speculative frames', async () => {
  for (const op of ['pixels', 'planes']) {
    let waited = true;
    const driver = mediaDriver(
      async () => ({ answer: { wants: [{ src: 'original.mp4', frames: [4], waited }] } }),
      (src) => src,
      () => {},
    );
    const req = { op, at: { frame: 17 } };
    await assert.rejects(driver.exact(req, 0), /17.*original\.mp4/);
    waited = false;
    assert.equal((await driver.exact(req, 0)).answer.wants[0].waited, false);
  }
});

test('readback reports a failed source instead of exporting without it', async () => {
  const driver = mediaDriver(
    async () => ({ answer: { wants: [{ src: 'title.svg', frames: [], waited: true, open: true }] } }),
    () => {
      throw new Error('missing file');
    },
    () => {},
  );
  await assert.rejects(driver.exact({ op: 'planes', at: { frame: 2 } }, 3), /2.*title\.svg.*missing file/);
});

// A paused preview that the rest bake reads around (#1578). The bake's readbacks draw other frames than the one the
// preview shows, so neither the engine (Media::next_frame) nor the driver counts them against the preview's clips:
// counting them let go of the paused frame's clip and its decoder, and the frame showed nothing until both opened it
// again. A clip still opening is kept too, and counted from the draw its timing came in, as the engine counts it.
test('readbacks while a preview rests never let go of its clip', async () => {
  let opened: () => void = () => {};
  const scanned = new Promise<void>((r) => (opened = r));
  const inputs: string[] = [];
  const decoded: string[] = [];
  const disposed: string[] = [];
  class Input {
    source: string;
    constructor({ source }: { source: string }) {
      this.source = source;
      inputs.push(source);
    }
    async getPrimaryVideoTrack() {
      return { rotation: 0, canDecode: async () => true, computeDuration: async () => 0.1, getColorSpace: async () => ({}) };
    }
    dispose() {
      disposed.push(this.source);
    }
  }
  class EncodedPacketSink {
    async *packets() {
      await scanned;
      for (let i = 0; i < 3; i++) yield { timestamp: i / 30, type: i ? 'delta' : 'key' };
    }
  }
  class VideoSampleSink {
    async *samplesAtTimestamps(stamps: AsyncIterable<number>) {
      decoded.push('clip.mp4');
      for await (const _ of stamps) yield null;
    }
  }
  const { mediabunnyFrom } = await import('../runtime/engine-media.ts');
  mediabunnyFrom(async () => ({ Input, EncodedPacketSink, VideoSampleSink, ALL_FORMATS: [] }) as never);

  // the engine's side: a preview's fed clip, by the preview's draw it was last drawn at
  let draws = 0;
  let held: number | null = null;
  const driver = mediaDriver(
    async (req) => {
      if (req.op === 'clip') held = draws;
      return { answer: req.op === 'pixels' ? { wants: [] } : null };
    },
    (src) => src,
    () => {},
    { files: { blob: async () => new Blob(), source: (src) => src as never } },
  );
  const preview = () => {
    draws++;
    if (held !== null && held + 2 < draws) held = null;
    if (held === null) return [{ src: 'clip.mp4', preview: 'v', frames: [], waited: true, open: true }];
    held = draws;
    return [{ src: 'clip.mp4', preview: 'v', frames: [0], waited: true }];
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const bake = async (n: number) => {
    for (let i = 0; i < n; i++) await driver.exact({ op: 'pixels', at: { frame: 40 + i } });
  };

  // the paused frame asks for its clip; the bake reads on while it opens, and after
  driver.want(preview());
  await bake(3);
  opened();
  while (held === null) await tick();
  await bake(10);
  driver.want(preview());
  await bake(10);
  driver.want(preview());
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(held, draws);
  assert.deepEqual(inputs, ['clip.mp4']);
  assert.deepEqual(disposed, []);
  // the paused frame's clip is decoded for it
  assert.ok(decoded.length > 0);
});

// A clip in camera Log, once interpreted, comes in as its decoder's own planes at their depth, range and sampling
// (protocol.rs `Ycbcr`), its code values as recorded: the browser's RGBA would expand limited range and clip, and
// round to 8 bits. Interpreting it lets the clip go, so it is opened again and its timing handed in again.
test('an interpreted clip comes in as its own planes, code for code', async () => {
  // a 2×2 10-bit 4:2:2 frame in full range, its samples in the low bits as WebCodecs gives them
  const y = [64, 512, 940, 1019],
    cb = [100, 200],
    cr = [300, 400];
  const frame = {
    format: 'I422P10',
    colorSpace: { fullRange: true },
    visibleRect: { width: 2, height: 2 },
    allocationSize: () => 16,
    async copyTo(dst: Uint8Array) {
      const v = new DataView(dst.buffer, dst.byteOffset);
      [...y, cb[0]!, cb[1]!, cr[0]!, cr[1]!].forEach((s, i) => v.setUint16(i * 2, s, true));
      return [
        { offset: 0, stride: 4 },
        { offset: 8, stride: 2 },
        { offset: 12, stride: 2 },
      ];
    },
    close() {},
  };
  class Input {
    async getPrimaryVideoTrack() {
      return { rotation: 0, canDecode: async () => true, computeDuration: async () => 0.1, getColorSpace: async () => ({}) };
    }
    dispose() {}
  }
  class EncodedPacketSink {
    async *packets() {
      yield { timestamp: 0, type: 'key' };
    }
  }
  class VideoSampleSink {
    async *samplesAtTimestamps(stamps: AsyncIterable<number>) {
      for await (const _ of stamps) yield { toVideoFrame: () => frame, close() {} };
    }
  }
  const { mediabunnyFrom } = await import('../runtime/engine-media.ts');
  mediabunnyFrom(async () => ({ Input, EncodedPacketSink, VideoSampleSink, ALL_FORMATS: [] }) as never);
  const asked: { req: Record<string, unknown>; bytes?: Uint8Array }[] = [];
  const driver = mediaDriver(
    async (req, bytes) => {
      asked.push({ req, bytes: bytes?.slice() });
      return { answer: null };
    },
    (src) => src,
    () => {},
    { files: { blob: async () => new Blob(), source: (src) => src as never } },
  );
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const settle = async () => {
    for (let i = 0; i < 20; i++) await tick();
  };
  const clips = () => asked.filter((a) => a.req.op === 'clip').length;
  driver.want([{ src: 'log.mp4', frames: [], waited: true, open: true }]);
  await settle();
  assert.equal(clips(), 1);

  await driver.interpret('log.mp4', 'slog3-sgamut3cine');
  assert.deepEqual(asked.at(-1)!.req, {
    op: 'interpret',
    src: 'log.mp4',
    colour: 'slog3-sgamut3cine',
  });
  // as the engine, which let go of the clip, asks for it again
  driver.want([{ src: 'log.mp4', frames: [], waited: true, open: true }]);
  await settle();
  assert.equal(clips(), 2);
  driver.want([{ src: 'log.mp4', frames: [0], waited: true }]);
  await settle();
  const handed = asked.find((a) => a.req.op === 'frame')!;
  assert.deepEqual(handed.req.ycbcr, {
    matrix: 'bt709',
    sixteen: true,
    fullRange: true,
    sampling: '422',
  });
  const v = new DataView(handed.bytes!.buffer);
  const samples = Array.from({ length: 8 }, (_, i) => v.getUint16(i * 2, true) >> 6);
  // Y′ rows, then Cb and Cr interleaved
  assert.deepEqual(samples, [...y, cb[0], cr[0], cb[1], cr[1]]);
  // the same again is no change
  const n = asked.length;
  await driver.interpret('log.mp4', 'slog3-sgamut3cine');
  assert.equal(asked.length, n);

  // One file can be visible with two camera presets and its original at the same time.
  const readings = ['applelog', 'logc4-awg4', 'original'];
  driver.want(readings.map((reading) => ({ src: 'log.mp4', reading, frames: [], waited: true, open: true })));
  await settle();
  assert.deepEqual(
    asked
      .slice(n)
      .filter((a) => a.req.op === 'clip')
      .map((a) => a.req.reading)
      .sort(),
    readings,
  );
  driver.want(readings.slice(0, 2).map((reading) => ({ src: 'log.mp4', reading, frames: [0], waited: true })));
  await settle();
  assert.deepEqual(
    asked
      .slice(n)
      .filter((a) => a.req.op === 'frame')
      .map((a) => a.req.reading)
      .sort(),
    readings.slice(0, 2),
  );
});

// The engine lets go of what it holds of a file when it is told what the file was recorded in, and of every file when it
// is told of another colour configuration, then asks for each again: a picture not handed in again is waited for forever.
test('a picture comes in again once its colour, or the project’s colour configuration, is another', async () => {
  const handed: unknown[] = [];
  const driver = mediaDriver(
    async (req) => {
      if (req.op === 'file') handed.push(req.src);
      return { answer: null };
    },
    (src) => src,
    () => {},
    { files: { blob: async () => new Blob(), source: (src) => src as never } },
  );
  const drawn = async () => {
    driver.want(['a.svg', 'b.svg'].map((src) => ({ src, frames: [], waited: true, open: true })));
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    return handed.splice(0);
  };
  assert.deepEqual(await drawn(), ['a.svg', 'b.svg']);
  assert.deepEqual(await drawn(), [], 'the engine has them');
  await driver.interpret('/a.svg', 'slog3-sgamut3cine');
  assert.deepEqual(await drawn(), ['a.svg']);
  driver.recoloured();
  assert.deepEqual(await drawn(), ['a.svg', 'b.svg']);
});
