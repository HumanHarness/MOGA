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
