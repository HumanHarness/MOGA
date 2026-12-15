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

// A paused preview that the rest bake reads around (#1578). The engine starts a fed clip's clock when its timing comes
// in (Media::feed_for) and lets it go after two frames drawn without it (Media::next_frame); the driver mirrors that to
// free the clip's decoder. Opening a clip takes longer than the bake's readbacks, so a driver that counted from the
// open's ask let go of a decoder the engine still held, and the paused frame waited on frames nobody decoded.
test('a preview clip opened while readbacks draw is decoded for the frame it was opened for', async () => {
  let opened: () => void = () => {};
  const scanned = new Promise<void>((r) => (opened = r));
  const decoded: string[] = [];
  const disposed: string[] = [];
  class Input {
    source: string;
    constructor({ source }: { source: string }) {
      this.source = source;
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

  // the engine's side, as engine/src/media/mod.rs keeps a preview's fed clip
  let frame = 0;
  let held: number | null = null;
  const paint = () => {
    frame++;
    if (held !== null && held + 2 < frame) held = null;
  };
  let changes = 0;
  const driver = mediaDriver(
    async (req) => {
      if (req.op === 'clip') held = frame;
      if (req.op === 'pixels') paint();
      return { answer: req.op === 'pixels' ? { wants: [] } : null };
    },
    (src) => src,
    () => changes++,
    { files: { blob: async () => new Blob(), source: (src) => src as never } },
  );
  const preview = () => {
    paint();
    if (held === null) return [{ src: 'clip.mp4', preview: 'v', frames: [], waited: true, open: true }];
    held = frame;
    return [{ src: 'clip.mp4', preview: 'v', frames: [0], waited: true }];
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  // the paused frame asks for its clip; the bake reads two frames of its own while it opens
  driver.want(preview());
  await driver.exact({ op: 'pixels', at: { frame: 40 } });
  await driver.exact({ op: 'pixels', at: { frame: 41 } });
  opened();
  while (held === null) await tick();
  await driver.exact({ op: 'pixels', at: { frame: 42 } });
  // its timing came in: the paused frame is drawn again, and waits on the clip's frame
  assert.ok(changes > 0);
  driver.want(preview());
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(disposed, []);
  assert.deepEqual(decoded, ['clip.mp4']);
});
