import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameDiff, MAX_DIFF, RADIUS } from '../ops/frame-diff.ts';

const W = 320;
const H = 120;
type Box = { x: number; y: number; w: number; h: number; rgb?: [number, number, number] };
// a frame of thin dark strokes on white, like a line of text, each stroke its own box
function frame(boxes: Box[]): Uint8Array {
  const px = new Uint8Array(W * H * 4).fill(255);
  for (const b of boxes) for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) px.set([...(b.rgb ?? [30, 30, 30]), 255], (y * W + x) * 4);
  return px;
}
// a "line of text": 24 strokes 2 px wide, 10 px apart
const line = (dx = 0, drift = 0, rgb?: [number, number, number]) =>
  Array.from({ length: 24 }, (_, k) => ({ x: 20 + k * 10 + dx + Math.round((drift * k) / 23), y: 40, w: 2, h: 14, rgb }));

test('scene CI does not count text that another machine laid out a pixel or two over', () => {
  const golden = frame(line());
  assert.equal(frameDiff(golden, frame(line()), W, H), 0, 'the same frame');
  assert.equal(frameDiff(golden, frame(line(1)), W, H), 0, 'the whole line a pixel over');
  assert.equal(frameDiff(golden, frame(line(0, RADIUS)), W, H), 0, 'the line drifting along its length by up to 2 px');
});

test('scene CI still counts a real change: something moved, recoloured, added or gone', () => {
  const golden = frame(line());
  const fails = (boxes: Box[], why: string) => assert.ok(frameDiff(golden, frame(boxes), W, H) > MAX_DIFF, why);
  fails(line(4), 'the line moved 4 px');
  fails(line(0, 0, [200, 40, 40]), 'another colour');
  fails(line().slice(0, 18), 'the last words gone');
  fails([...line(), { x: 40, y: 80, w: 120, h: 12 }], 'a bar added');
});

test('the picture of the difference marks what counted in red and what was let through in orange', () => {
  const out = new Uint8Array(W * H * 4);
  frameDiff(frame(line()), frame([...line(1), { x: 40, y: 80, w: 20, h: 4 }]), W, H, out);
  const at = (x: number, y: number) => [...out.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)];
  assert.deepEqual(at(45, 81), [255, 0, 0], 'the bar added');
  assert.deepEqual(at(20, 45), [255, 160, 0], 'the stroke a pixel over');
});
