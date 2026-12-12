// A baked frame counts only for what it was baked from (core/bake-key.ts, runtime/baked.ts): the same document gives
// the same keys on the stage page as in the bake; an edit gives new keys to the frames it shows on and no others, and
// the other theme gives every frame another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { bakeFrameKeyer, bakeSegmentKeyer, bakeSeconds, fingerprint, projectBakeKeys } from '../core/bake-key.ts';
import type { Doc, Layer } from '../core/types.ts';

const doc = (x: number) =>
  ({
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    elements: [
      { id: 'a', type: 'shape', start: 0, end: 1, props: { x: 100, y: 90, w: 40, h: 40, fill: '#f00' } },
      { id: 'shot', type: 'composition', start: 1, end: 2, elements: [{ id: 'b', type: 'shape', props: { x, y: 90, w: 40, h: 40, fill: '#00f' } }] },
    ],
  }) as unknown as Doc;
const keys = (d: Doc, theme = 'light') => Array.from({ length: 60 }, (_, n) => bakeFrameKeyer(compile(d, {}), theme)(n));

test('editing the middle of three consecutive elements in the same group keeps the first and last baked seconds at each size', () => {
  const consecutive = (fill: string): Doc => ({
    ...doc(0),
    meta: { width: 480, height: 272, fps: 12, duration: 3 },
    elements: ['#f00', fill, '#00f'].map((color, at) => ({
      id: 'part' + at,
      type: 'shape',
      start: at,
      end: at + 1,
      props: { w: 100, h: 100, fill: color },
    })),
  });
  for (const size of [0.5, 0.25]) {
    const before = bakeSegmentKeyer(compile(consecutive('#0f0'), {}), 'light', 'full', size);
    const after = bakeSegmentKeyer(compile(consecutive('#ff0'), {}), 'light', 'full', size);
    assert.deepEqual(
      [0, 1, 2].filter((s) => before(s) !== after(s)),
      [1],
    );
  }
});

test('the same document gives the same keys; an edit changes the frames it shows on; the other theme all', () => {
  const k = keys(doc(100));
  assert.ok(k.every((x) => /^[0-9a-f]{16}$/.test(x)));
  assert.deepEqual(keys(JSON.parse(JSON.stringify(doc(100)))), k);
  const edited = keys(doc(101));
  const changed = edited.flatMap((x, n) => (x === k[n] ? [] : [n]));
  assert.equal(changed[0], 30);
  assert.equal(changed.length, 30);
  assert.ok(keys(doc(100), 'dark').every((x, n) => x !== k[n]));
});

test('off-screen elements still affect their card contents and the camera that focuses on them', () => {
  const at = (d: Doc) => bakeFrameKeyer(compile(d, {}), 'light')(0);
  const base: Doc = {
    ...doc(0),
    elements: [
      { id: 'badge', type: 'shape', start: 0, end: 1, card: 'plate', props: { w: 10, h: 10 } },
      { id: 'plate', type: 'shape', start: 1, end: 2, props: { opacity: 1 } },
    ],
  };
  const card = at(base);
  base.elements![1]!.props!.opacity = 0.5;
  assert.notEqual(card, at(base));

  const focus: Doc = {
    ...doc(0),
    camera: { props: { lens: 1200, aperture: 30, focus: '@target' } },
    elements: [
      { id: 'front', type: 'shape', props: { w: 100, h: 100 } },
      { id: 'later', type: 'composition', start: 1, end: 2, elements: [{ id: 'target', type: 'shape', props: { z: 10 } }] },
    ],
  };
  const firstFrame = at(focus);
  const target = focus.elements![1]!.elements![0]!.props!;
  target.fill = '#f00';
  assert.equal(firstFrame, at(focus));
  target.z = 200;
  assert.notEqual(firstFrame, at(focus));
});

test('the order of an inline group and an overlapping element affects the baked frame', () => {
  const d = doc(100);
  d.elements![1]!.start = 0;
  const first = bakeFrameKeyer(compile(d, {}), 'light')(0);
  d.elements!.reverse();
  assert.notEqual(first, bakeFrameKeyer(compile(d, {}), 'light')(0));
});

test('a baked second is named by its frames: an edit re-bakes only the seconds it touched', () => {
  const seg = (d: Doc) => Array.from({ length: bakeSeconds(compile(d, {})) }, (_, s) => bakeSegmentKeyer(compile(d, {}), 'light')(s));
  const a = seg(doc(100));
  assert.equal(a.length, 2);
  assert.notEqual(a[0], a[1]);
  const b = seg(doc(101));
  assert.equal(b[0], a[0]);
  assert.notEqual(b[1], a[1]);
});

test("editing a shape's anchor stop retains the baked seconds before it moves and after the shape leaves", () => {
  const segments = (x: number) => {
    const d: Doc = {
      version: 2,
      meta: { width: 64, height: 48, fps: 4, duration: 4 },
      elements: [
        {
          id: 'card',
          type: 'shape',
          start: 1,
          end: 3,
          props: { w: 32, h: 24, rotate: 45 },
          anim: [{ prop: 'anchorX', at: 1, from: 16, to: x, ease: 'linear', dur: 0.5 }],
        },
      ],
    };
    const key = bakeSegmentKeyer(compile(d, {}), 'light');
    return [0, 1, 2, 3].map(key);
  };
  const before = segments(4);
  assert.deepEqual(
    segments(8).flatMap((key, second) => (key === before[second] ? [] : [second])),
    [2],
  );
});

test('a second baked with less motion blur or at half size has a name of its own; full keeps the old name', () => {
  const c = compile(doc(100), {});
  const [full, fast, off] = ['full', 'fast', 'off'].map((m) => bakeSegmentKeyer(c, 'light', m)(0));
  assert.equal(full, bakeSegmentKeyer(c, 'light')(0));
  const half = bakeSegmentKeyer(c, 'light', 'full', 0.5)(0);
  assert.equal(new Set([full, fast, off, half]).size, 4);
});

test('code detail distinguishes the seconds that draw code, also when nested, at the same encoded size', () => {
  const film = doc(100);
  const child: Doc = {
    ...film,
    elements: [{ id: 'draw', type: 'code', start: 1, end: 2, props: { html: '<canvas></canvas>' } }],
  };
  const nested: Doc = {
    ...film,
    elements: [{ id: 'inner', type: 'composition', start: 0, end: 2, props: { composition: 'child' } }],
    precomps: { child },
  };
  for (const d of [child, nested]) {
    const c = compile(d, {});
    const full = bakeSegmentKeyer(c, 'light', 'full', 0.25);
    const half = bakeSegmentKeyer(c, 'light', 'full', 0.25, 0.5);
    const quarter = bakeSegmentKeyer(c, 'light', 'full', 0.25, 0.25);
    assert.equal(full(0), half(0));
    assert.equal(half(0), quarter(0));
    assert.equal(new Set([full(1), half(1), quarter(1)]).size, 3);
    assert.equal(full(1), bakeSegmentKeyer(c, 'light', 'full', 0.25, 1)(1));
  }
});

test('a nested edit changes the parent frames sampling it at their evaluated time and visibility', () => {
  const meta = { width: 80, height: 80, fps: 4, duration: 3 };
  const child = (fill: string, editedSecond: number): Doc => ({
    version: 2,
    meta: { ...meta, fps: 8 },
    elements: ['red', 'green', 'blue'].map((color, i) => ({
      id: 's' + i,
      type: 'shape',
      start: i,
      end: i + 1,
      props: { fill: i === editedSecond ? fill : color },
    })),
  });
  const changed = (props: Layer['props'], anim: Layer['anim'], cardOpacity = 1, editedSecond = 1) => {
    const frames = (fill: string) => {
      const c = compile(
        {
          version: 2,
          meta,
          elements: [
            { id: 'card', type: 'shape', end: 0.5, props: { opacity: cardOpacity } },
            { id: 'nest', type: 'composition', card: 'card', props: { composition: 'child', ...props }, anim },
          ],
          precomps: { child: child(fill, editedSecond) },
        },
        {},
      );
      const key = bakeFrameKeyer(c, 'light');
      return Array.from({ length: c.frames }, (_, n) => key(n));
    };
    const before = frames('green');
    return frames('yellow').flatMap((key, n) => (key === before[n] ? [] : [n]));
  };
  const keyed = (prop: string, to: number | boolean) => [{ prop, from: to, to, at: 0, dur: 0.25 }];
  assert.deepEqual(changed({}, keyed('in', 1)), [0, 1, 2, 3]);
  assert.deepEqual(changed({}, keyed('rate', 2)), [2, 3]);
  assert.deepEqual(changed({}, keyed('start', 1)), [8, 9, 10, 11]);
  assert.deepEqual(changed({ in: 3 }, keyed('loop', true)), [4, 5, 6, 7]);
  assert.deepEqual(
    changed({ in: 3 }, keyed('hold', true), 1, 2),
    Array.from({ length: 12 }, (_, n) => n),
  );
  assert.deepEqual(changed({ in: 1 }, keyed('scale', 0.001)), []);
  assert.deepEqual(changed({ in: 1 }, [], 0), []);
});

test('a preview shown smaller bakes at the next size up from it, half halving that; never a size the stage would not know', async () => {
  const { bakeScaleFor, bakeScaleOf, bakeSize, previewScaleOf } = await import('../core/bake-scale.ts');
  assert.equal(bakeScaleFor(1.4), 1.5);
  assert.equal(bakeScaleFor(3), 2);
  assert.equal(bakeScaleFor(1.1), 1.25);
  assert.equal(bakeScaleFor(1), 1);
  assert.equal(bakeScaleFor(0.71), 0.75);
  assert.equal(bakeScaleFor(0.71, 0.5), 0.375);
  assert.equal(bakeScaleFor(2.5, 0.5), 1);
  assert.equal(bakeScaleFor(2.5, 0.25), 0.5);
  assert.deepEqual(bakeSize(1920, 1080, 0.375), { width: 720, height: 406 });
  assert.deepEqual(bakeSize(8, 12, 0.0625), { width: 2, height: 2 });
  assert.equal(bakeScaleFor(0.05), 0.0625);
  assert.equal(bakeScaleOf(0.75), 0.75);
  assert.equal(bakeScaleOf(0.6), 1);
  for (const s of [1, 0.5, 0.25, 0.125, 0.0625]) assert.equal(previewScaleOf(s), s);
  for (const s of [undefined, -1, 0, 0.75, '0.5', Infinity]) assert.equal(previewScaleOf(s), 1);
});

test('project segment hits follow the compiled revision and view while older requests finish', () => {
  const revised = (x: number) => {
    const film = doc(x);
    film.elements!.push({ id: 'script', type: 'code', props: { html: '<canvas></canvas>' } });
    return compile(film, {});
  };
  const orig = revised(60);
  const next = revised(120);
  const old = projectBakeKeys(orig, 'light');
  const oldKey = old.segment(1);
  const current = projectBakeKeys(next, 'light');
  assert.notEqual(current.segment(1), oldKey);
  assert.equal(current.segment(0), old.segment(0));
  for (const c of [orig, next, orig]) {
    for (const [theme, motion, scale, detail, group] of [
      ['light', 'full', 1, 1, ''],
      ['dark', 'off', 1, 1, ''],
      ['light', 'full', 0.5, 0.25, 'shot'],
      ['light', 'full', 1, 0.5, ''],
      ['light', 'full', 1, 1, ''],
    ] as const) {
      const actual = projectBakeKeys(c, theme, motion, scale, detail, group);
      const exact = bakeSegmentKeyer(c, theme, motion, scale, detail, group);
      const frame = bakeFrameKeyer(c, theme, detail);
      for (const s of [1, 0, 1]) {
        assert.equal(actual.segment(s), exact(s));
        assert.equal(actual.frame(s * 30 + 4), frame(s * 30 + 4));
      }
    }
  }
  assert.equal(old.segment(1), oldKey);
  assert.equal(current.segment(1), bakeSegmentKeyer(next, 'light')(1));
});

test('a video frame is named by the source frame it shows: trims keep it, `in`, `start` and `rate` move it', () => {
  const clip = (el: Partial<Layer>, props: Layer['props'] = {}): Doc =>
    ({
      version: 2,
      meta: { width: 320, height: 180, fps: 30, duration: 2 },
      elements: [{ id: 'v', type: 'video', start: 0, end: 2, ...el, props: { src: '/media/v.mp4', x: 160, y: 90, w: 320, h: 180, in: 1, ...props } }],
    }) as unknown as Doc;
  const changed = (a: Doc, b: Doc) => {
    const [x, y] = [keys(a), keys(b)];
    return x.flatMap((k, n) => (k === y[n] ? [] : [n]));
  };
  const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
  const base = clip({});
  // The left edge 10 frames later, as the Studio trims (in + 10 frames): only the uncovered frames change.
  assert.deepEqual(changed(base, clip({ start: '10f' }, { in: 1 + 10 / 30 })), range(0, 10));
  assert.deepEqual(changed(base, clip({ end: '50f' })), range(50, 60));
  assert.deepEqual(changed(base, clip({}, { in: 1.5 })), range(0, 60));
  assert.deepEqual(changed(base, clip({}, { rate: 2 })), range(1, 60));
  assert.deepEqual(changed(base, clip({}, { start: 0.5 })), range(1, 60));
  // `in` keyed from its resting value at 1 s: the frames before the key, and the key's own, are kept. (A first key
  // holds its `from` before it, so one from another value changes them all.)
  assert.deepEqual(changed(base, clip({ anim: [{ prop: 'in', at: 1, from: 1, to: 3, ease: 'linear', dur: 0.5 }] })), range(31, 60));
  assert.deepEqual(changed(base, clip({ anim: [{ prop: 'in', at: 1, from: 2, to: 3, ease: 'linear', dur: 0.5 }] })), range(0, 60));
});

test('a key ignores the last bit of an eased value, where the stage page and Node can round differently', () => {
  // WebKit's u ** 3 and either engine's Math.sin can differ from Node's in the last bit; moga-promo then baked 21
  // seconds that the stage page never found.
  const near = (v: number) => v + Math.abs(v) * Number.EPSILON;
  for (const v of [0.1 + 0.2, 0.7 ** 3, Math.sin(1.3) * 960, 123.456789]) assert.equal(fingerprint([v, 'x']), fingerprint([near(v), 'x']));
  assert.notEqual(fingerprint([100.5]), fingerprint([100.501]));
});
