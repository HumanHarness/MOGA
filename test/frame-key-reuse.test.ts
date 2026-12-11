// Frame keys kept across compiled snapshots (core/frame-keyer.ts windowReuse) equal a cold evaluation, for a long
// run of random edits: keyframes, element windows, stacking, fixed and adjustment elements, cards, fills and themes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys } from '../core/frame-keyer.ts';
import type { Doc, Layer } from '../core/types.ts';

const FRAMES = 48;
const meta = { width: 64, height: 48, fps: 8, duration: FRAMES / 8, background: '#ffffff' };

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

test('keys reused across snapshots equal cold keys after 300 random edits', () => {
  const r = random(7);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  let layers: Layer[] = Array.from({ length: 5 }, (_, i) => ({
    id: 'e' + i,
    type: 'shape',
    start: int(0, 3),
    end: int(3, 6),
    props: { x: 10 + i * 8, y: 20, w: 10, h: 8, fill: '#336699' },
  }));
  let next = 5;
  const edits: ((l: Layer[]) => Layer[])[] = [
    (l) =>
      l.map((e, i) =>
        i === int(0, l.length - 1)
          ? {
              ...e,
              anim: [
                {
                  prop: pick(['x', 'y', 'scale', 'rotate', 'opacity']),
                  at: int(0, 4) + 'f',
                  from: int(0, 40),
                  to: int(0, 40),
                  ease: pick(['linear', 'inQuad', 'outCubic']),
                  dur: int(1, 16) / 8,
                },
              ],
            }
          : e,
      ),
    (l) => l.map((e, i) => (i === int(0, l.length - 1) ? { ...e, start: int(0, 3), end: int(3, 6) } : e)),
    (l) => l.map((e, i) => (i === int(0, l.length - 1) ? { ...e, props: { ...e.props, fill: pick(['#336699', '#993366', '#669933']) } } : e)),
    (l) => l.map((e, i) => (i === int(0, l.length - 1) ? { ...e, fixed: !e.fixed } : e)),
    (l) => (l.length > 2 ? [...l.slice(1), l[0]!] : l),
    (l) => (l.length > 2 ? l.filter((_, i) => i !== int(0, l.length - 1)) : l),
    (l) => [
      ...l,
      {
        id: 'e' + next++,
        type: pick(['shape', 'text', 'adjustment'] as const),
        start: int(0, 4),
        end: int(4, 6),
        props: { x: int(0, 60), y: int(0, 40), w: 12, h: 6, text: 'a' },
      },
    ],
    (l) => l.map((e, i) => (i === int(0, l.length - 1) ? { ...e, card: pick(l).id === e.id ? undefined : pick(l).id } : e)),
    (l) => l.map((e, i) => (i === int(0, l.length - 1) ? { ...e, motionBlur: e.motionBlur ? undefined : 180 } : e)),
  ];
  forgetReusedFrameKeys();
  let compared = 0;
  for (let step = 0; step < 300; step++) {
    layers = pick(edits)(layers);
    const doc: Doc = { version: 2, meta: { ...meta, background: step % 37 ? meta.background : '#000000' }, elements: layers };
    const theme = step % 23 ? 'light' : 'dark';
    const c = compile(doc, {});
    // Visit the frames out of order, as a scrub does.
    const order = Array.from({ length: c.frames }, (_, n) => n).sort(() => r() - 0.5);
    const warm = bakeFrameKeyer(c, theme);
    const reused = order.map((n) => [n, warm(n)] as const);
    const saved = new Map(reused);
    forgetReusedFrameKeys();
    const cold = bakeFrameKeyer(compile(doc, {}), theme);
    for (let n = 0; n < c.frames; n++) assert.equal(saved.get(n), cold(n), `step ${step} frame ${n}`);
    compared += c.frames;
    // Warm the cache with this revision again, so the next one reuses it.
    forgetReusedFrameKeys();
    for (let n = 0; n < c.frames; n++) bakeFrameKeyer(c, theme)(n);
  }
  assert.ok(compared >= 300 * FRAMES * 0.9);
});
