// Fixture expectations, independently specified in display order. These do not import the planner,
// stage, sample index or CPU painter. Tag bits 0..3 name the sample, bit 4 names the clip.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import type { FramePlan } from './plan.ts';

const ordinals = [1, 1, 2, 2, 2, 4, 6, 8];
export function expected(n: number) {
  const slow = n < 4;
  const sample = ordinals[n]!;
  const clip = slow ? 'slow' : 'fast';
  return {
    clip,
    sample,
    pts: sample * (slow ? 256 : 1000),
    timeBase: slow ? '1/1024' : '1/16000',
    ids: [clip, 'key', ...(n >= 2 ? ['glass'] : []), ...(n === 0 ? ['inactive'] : [])],
    x: 24 + 4 * n,
    opacity: 0.5 + n / 16,
    localFrame: n < 2 ? null : Math.max(0, n - 3),
    green: 80 + 16 * (n - 2),
  };
}
export function checkPlan(p: FramePlan) {
  const o = expected(p.frameIndex);
  assert.deepEqual(
    p.elements.map((e) => e.id),
    o.ids,
  );
  const [v, box, code] = p.elements;
  assert.ok(v?.type === 'video');
  assert.deepEqual([v.src, v.sample, v.pts, v.timeBase], ['media/' + o.clip + '.mov', o.sample, o.pts, o.timeBase]);
  assert.deepEqual([box!.x, box!.opacity], [o.x, o.opacity]);
  if (o.localFrame !== null) {
    assert.ok(code?.type === 'code');
    assert.deepEqual([code.localFrame, code.params], [o.localFrame, { green: o.green }]);
  }
}

export function readTag(p: PNG) {
  let tag = 0;
  for (let bit = 0; bit < 5; bit++) {
    const gray = p.data[(4 * p.width + 8 * bit + 4) * 4]!;
    assert.ok(Math.min(Math.abs(gray - 32), Math.abs(gray - 224)) <= 4, 'missing source tag');
    if (gray > 128) tag |= 1 << bit;
  }
  return { clip: tag & 16 ? 'fast' : 'slow', sample: tag & 15 };
}

export function expectedPicture(n: number, greenOffset = 0): PNG {
  const o = expected(n),
    tag = o.sample + (o.clip === 'slow' ? 0 : 16);
  const out = new PNG({ width: 96, height: 64 });
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 96; x++) {
      const gray = y < 8 && x < 40 ? (tag & (1 << Math.floor(x / 8)) ? 224 : 32) : o.clip === 'slow' ? 40 + 20 * o.sample : 128 + 8 * o.sample;
      let r = gray,
        g = gray,
        b = gray;
      if (x >= o.x - 8 && x < o.x + 8 && y >= 28 && y < 44) r = g = b = Math.round(228 * o.opacity + gray * (1 - o.opacity));
      if (o.localFrame !== null && x >= 24 + 4 * o.localFrame && x < 40 + 4 * o.localFrame && y >= 32 && y < 44) {
        r = Math.round((r + 32) / 2);
        g = Math.round((g + o.green + greenOffset) / 2);
        b = Math.round((b + 224) / 2);
      }
      if (n === 0 && x >= 84 && x < 92 && y >= 52 && y < 60) [r, g, b] = [255, 0, 0];
      out.data.set([r, g, b, 255], (y * 96 + x) * 4);
    }
  return out;
}
export function compare(actual: PNG, wanted: PNG, tolerance: number, label: string) {
  assert.deepEqual([actual.width, actual.height], [wanted.width, wanted.height], label);
  let max = 0,
    worst = 0;
  for (let i = 0; i < wanted.data.length; i++) {
    const diff = Math.abs(actual.data[i]! - wanted.data[i]!);
    if (diff > max) {
      max = diff;
      worst = i;
    }
  }
  assert.ok(
    max <= tolerance,
    `${label}: maximum channel delta ${max} at (${Math.floor(worst / 4) % wanted.width},${Math.floor(worst / 4 / wanted.width)}), expected ${wanted.data[worst]}, got ${actual.data[worst]}`,
  );
  return max;
}
