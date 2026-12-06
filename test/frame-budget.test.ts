// The decoded pictures the stage holds ahead (runtime/frame-budget.ts): by device, half a second always fits (smaller
// pictures where the device holds little), and a page ended while baked frames played holds half as much next time.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { deviceTier, frameBudget, bakedPlaying, bakedPlayed } = await import('../runtime/frame-budget.ts');
const MiB = 1 << 20;
const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', maxTouchPoints: 5 };

test('each device gets its own budget', () => {
  assert.equal(deviceTier(ipad).tier, 'ipad');
  assert.equal(deviceTier({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }).bytes, 32 * MiB);
  assert.equal(deviceTier({ userAgent: 'Chrome', deviceMemory: 8 }).bytes, 256 * MiB);
  assert.equal(deviceTier({ userAgent: 'Chrome', deviceMemory: 0.5 }).bytes, 24 * MiB);
  assert.equal(deviceTier({ userAgent: 'Mozilla/5.0 (Macintosh) Safari', maxTouchPoints: 0 }).tier, 'desktop');
});

test('an iPad decodes 1080p smaller so half a second at 60 fps fits in its budget', () => {
  const b = frameBudget(1920, 1080, 60, ipad);
  assert.ok(b.scale < 1 && b.scale >= 0.5);
  const w = Math.round(1920 * b.scale),
    h = Math.round(1080 * b.scale);
  assert.ok(30 * w * h * 4 <= b.bytes * 1.01);
  assert.equal(frameBudget(1920, 1080, 60, { userAgent: 'Chrome', deviceMemory: 8 }).scale, 1);
});

test('a page ended while baked frames played halves the next budget; three clean stretches bring it back', async () => {
  const before = frameBudget(1920, 1080, 60, ipad).bytes;
  bakedPlaying();
  // the page is ended here: the next page load finds the mark
  const again = (await import('../runtime/frame-budget.ts' + '?reload')) as typeof import('../runtime/frame-budget.ts');
  assert.equal(again.frameBudget(1920, 1080, 60, ipad).bytes, before / 2);
  for (let i = 0; i < 3; i++) {
    bakedPlaying();
    bakedPlayed();
  }
  assert.equal(frameBudget(1920, 1080, 60, ipad).bytes, before);
});
