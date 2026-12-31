// Where 批注's words open (studio/features/toolbar-place.ts) and where the icons of what was said sit on the frame
// (studio/features/said-spots.ts), and which parts of it they are about.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besideFrame, byPick, type Rect } from '../studio/features/toolbar-place.ts';
import { besideCorners, partsOnFrame } from '../studio/features/said-spots.ts';

const area = { w: 1440, h: 900 };
const size = { w: 480, h: 200 };
const rect = (at: { x: number; b: number }, s = size): Rect => ({ x: at.x, y: area.h - at.b - s.h, ...s });
const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
/** Between the two, edge to edge. */
const gap = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));

test('the words open right by a part of the frame, off it and inside the window, wherever it is', () => {
  for (const x of [0, 500, 900, 1340])
    for (const y of [60, 400, 780]) {
      const part = { x, y, w: 100, h: 90 };
      const words = rect(byPick(area, size, part)!);
      assert.ok(apart(words, part), `over ${x},${y}`);
      assert.ok(gap(words, part) <= 24, `far from ${x},${y}`);
      assert.ok(words.x >= 0 && words.y >= 0 && words.x + words.w <= area.w && words.y + words.h <= area.h);
    }
});

test('words that wrap onto more lines stay on the side they opened on', () => {
  const part = { x: 600, y: 300, w: 200, h: 270 };
  const side = (h: number) => rect(byPick(area, { w: size.w, h }, part)!, { w: size.w, h }).y > part.y;
  assert.equal(side(200), side(260));
});

test('a part as large as the window leaves the words no side: they go beside the frame, or nowhere by it', () => {
  assert.equal(byPick(area, size, { x: 300, y: 40, w: 900, h: 760 }), null);
  assert.equal(byPick(area, size, null), null);
  const frame = { x: 520, y: 100, w: 900, h: 506 };
  assert.ok(apart(rect(besideFrame(area, size, frame)!), frame));
});

test('icons sit by the corner of what they are about, on the frame, none on another', () => {
  const frame = { w: 800, h: 450 };
  const whole = { x: 0, y: 0, ...frame };
  const part = { x: 100, y: 100, w: 200, h: 80 };
  const at = besideCorners([part, part, whole, whole, { x: 700, y: 430, w: 300, h: 90 }], 24, frame);
  assert.ok(at[0]!.x >= part.x + part.w);
  for (const p of at) assert.ok(p.x >= 0 && p.y >= 0 && p.x + 24 <= frame.w && p.y + 24 <= frame.h);
  for (const [i, p] of at.entries()) for (const q of at.slice(i + 1)) assert.ok(apart({ ...p, w: 24, h: 24 }, { ...q, w: 24, h: 24 }));
});

test('a comment on a region of a layer that covers the frame shows the region alone; one on an element, the element', () => {
  const page = { layer: 'scene', box: { x: 0, y: 0, w: 1920, h: 1080 } };
  const region = { x: 200, y: 160, w: 400, h: 300 };
  const elements = new Set(['scene']);
  assert.deepEqual(partsOnFrame({ regions: [region], elements }, [page]), { regions: [region], boxes: [] });
  assert.deepEqual(partsOnFrame({ regions: [], elements }, [page]), { regions: [], boxes: [page] });
});
