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
