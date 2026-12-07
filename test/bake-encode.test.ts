// A bake stopped while ffmpeg is behind must end, not wait for a drain that never comes (it held every bake after it).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { encode } from '../ops/registry/bake.ts';

test('a stopped encode settles and its writes fail', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-encode-'));
  const stop = new AbortController();
  const frame = Buffer.alloc(1920 * 1080 * 4, 128);
  let writes = 0;
  let failed: unknown = null;
  let fed!: () => void;
  // the encode can settle (ffmpeg killed) a moment before the feed's pending write fails: wait for both
  const feedDone = new Promise<void>((r) => (fed = r));
  const done = encode(
    ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1920x1080', '-framerate', '60', '-i', '-'],
    1920 * 1080,
    60,
    path.join(dir, 'x.mp4'),
    stop.signal,
    async (write) => {
      try {
        for (let i = 0; i < 600; i++) {
          if (i === 5) stop.abort();
          await write(frame);
          writes++;
        }
      } catch (e) {
        failed = e;
        throw e;
      } finally {
        fed();
      }
    },
  );
  const result = await Promise.race([
    done.then(
      () => 'resolved',
      () => 'rejected',
    ),
    new Promise((r) => setTimeout(() => r('hung'), 15000).unref()),
  ]);
  assert.equal(result, 'rejected');
  await Promise.race([feedDone, new Promise((r) => setTimeout(r, 15000).unref())]);
  assert.ok(failed, 'a write after the stop fails');
  assert.ok(writes < 600);
  fs.rmSync(dir, { recursive: true, force: true });
});
