// Frame keys kept across compiled snapshots (core/frame-keyer.ts windowReuse) equal a cold evaluation, for a long
// run of random edits: keyframes, element windows, stacking, fixed and adjustment elements, cards, fills and themes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys, placementReuses } from '../core/frame-keyer.ts';
import type { Doc, Layer } from '../core/types.ts';

const FRAMES = 48;
const meta = { width: 64, height: 48, fps: 8, duration: FRAMES / 8, background: '#ffffff' };

// A clip's or a nested composition's timing as the Studio edits it: `in`, `rate` and a delay (`start` prop) by hand,
// or a trim of the left edge that moves `in` by as much.
function retime(e: Layer, r: () => number): Layer {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  if (r() < 0.4) {
    const shift = pick([1, 2, -1]) / 8;
    const start = Math.max(0, Number(e.start ?? 0) + shift);
    return { ...e, start, props: { ...e.props, in: Math.max(0, Number(e.props?.in ?? 0) + (start - Number(e.start ?? 0)) * Number(e.props?.rate ?? 1)) } };
  }
  return { ...e, props: { ...e.props, [pick(['in', 'rate', 'start'])]: pick([0, 0.25, 0.5, 1, 2]) || undefined } };
}

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

test('keys reused across snapshots equal cold keys after 600 random edits', () => {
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
  layers.push({ id: 'clip', type: 'video', start: 1, end: 5, props: { src: '/media/clip.mp4', x: 30, y: 20, w: 20, h: 12, in: 0.5 } });
  let next = 5;
  const edits: ((l: Layer[]) => Layer[])[] = [
    (l) => l.map((e) => (e.type === 'video' ? retime(e, r) : e)),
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
    // Placement only: keep most of the element's track and add or move one keyframe, often to values it already
    // holds, so some frames keep their pose and others do not.
    (l) =>
      l.map((e, i) =>
        i === int(0, l.length - 1)
          ? {
              ...e,
              anim: [
                ...(e.anim ?? []).filter(() => r() < 0.7),
                {
                  prop: pick(['x', 'y', 'scale', 'anchorX'] as const),
                  at: int(0, 5) + 'f',
                  from: pick([10, 20, undefined]),
                  to: pick([10, 20, 30]),
                  ease: pick(['linear', 'hold', 'outCubic']),
                  dur: int(0, 12) / 8,
                },
              ],
            }
          : e,
      ),
    (l) =>
      l.map((e, i) =>
        i === int(0, l.length - 1)
          ? {
              ...e,
              path:
                r() < 0.3
                  ? undefined
                  : [
                      { at: 0, x: 10, y: 10 },
                      { at: int(1, 4) / 8, x: pick([10, 30]), y: 20 },
                      { at: 0.75, x: 30, y: pick([20, 40]) },
                    ],
            }
          : e,
      ),
    (l) => l.map((e, i) => (i === int(0, l.length - 1) ? { ...e, props: { ...e.props, x: pick([10, 20, 30]), scale: pick([1, 1.5]) } } : e)),
  ];
  forgetReusedFrameKeys();
  const before = placementReuses();
  let compared = 0;
  for (let step = 0; step < 600; step++) {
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
  assert.ok(compared >= 600 * FRAMES * 0.9);
  const placed = placementReuses() - before;
  assert.ok(placed > 50, `placement reuse kept ${placed} frames`);
});

test('group keys reused across snapshots equal cold keys in nested, grouped, transitioned and camera compositions', () => {
  const r = random(11);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const shapes = (prefix: string): Layer[] =>
    Array.from({ length: 3 }, (_, i) => ({
      id: prefix + i,
      type: 'shape',
      start: int(0, 2),
      end: int(3, 5),
      props: { x: 10 + i * 8, y: 20, z: i * 5, w: 10, h: 8, fill: '#336699' },
      anim: i ? [] : [{ prop: 'x', at: 0, from: 10, to: 30, ease: 'linear', dur: 5 }],
    }));
  const lists: Record<'top' | 'inner' | 'child', Layer[]> = { top: shapes('t'), inner: shapes('i'), child: shapes('c') };
  lists.inner.push({ id: 'clip', type: 'video', start: 0, end: 3, props: { src: '/media/clip.mp4', x: 30, y: 20, w: 20, h: 12, in: 0.5 } });
  let nest: Layer = {
    id: 'nest',
    type: 'composition',
    start: 0,
    end: 6,
    props: { composition: 'child', x: 20 },
    anim: [{ prop: 'rate', at: 2, from: 1, to: 1.5, dur: 1 }],
  };
  // A themed position: the same document places the element elsewhere in dark.
  lists.top[2] = { ...lists.top[2]!, props: { ...lists.top[2]!.props, x: '{space.pad}' } };
  const tokens = { space: { pad: { $type: 'number', $value: 12, $extensions: { dark: 24 } } } };
  let childFps = 8;
  let camera: Doc['camera'];
  let transition: { type: 'fade' | 'push'; dur: number } | undefined;
  let next = 0;
  const one = (l: Layer[], f: (e: Layer) => Layer) => {
    const at = int(0, l.length - 1);
    return l.map((e, i) => (i === at ? f(e) : e));
  };
  const edits: (() => void)[] = [
    () => {
      lists.inner = lists.inner.map((e) => (e.type === 'video' ? retime(e, r) : e));
    },
    () => {
      nest = retime(nest, r);
    },
    () => {
      const k = pick(['top', 'inner', 'child'] as const);
      lists[k] = one(lists[k], (e) => ({
        ...e,
        anim: [
          ...(e.anim ?? []).filter(() => r() < 0.7),
          {
            prop: pick(['x', 'y', 'scale', 'z', 'opacity'] as const),
            at: int(0, 30) + 'f',
            from: pick([10, 20, undefined]),
            to: pick([10, 20, 30]),
            ease: pick(['linear', 'hold']),
            dur: int(0, 12) / 8,
          },
        ],
      }));
    },
    () => {
      const k = pick(['top', 'inner', 'child'] as const);
      lists[k] = one(lists[k], (e) => ({ ...e, props: { ...e.props, fill: pick(['#336699', '#993366']) } }));
    },
    () => {
      const k = pick(['top', 'inner', 'child'] as const);
      lists[k] = one(lists[k], (e) => ({ ...e, start: int(0, 2), end: int(3, 5) }));
    },
    () => {
      const k = pick(['top', 'inner', 'child'] as const);
      lists[k] = [...lists[k], { id: 'n' + next++, type: 'shape', start: int(0, 3), end: int(3, 5), props: { x: int(0, 60), y: int(0, 40), w: 6, h: 6 } }];
    },
    () => {
      camera = pick([
        undefined,
        { props: { zoom: 1.2 } },
        { props: { lens: 800, aperture: 20, focus: '@t1' } },
        { props: { zoom: 1, motionBlur: 180 }, anim: [{ prop: 'x', at: 0, from: 30, to: 50, dur: 2 }] },
      ] as Doc['camera'][]);
    },
    () => {
      childFps = pick([8, 12]);
    },
    () => {
      const k = pick(['top', 'inner', 'child'] as const);
      lists[k] = one(lists[k], (e) => ({
        ...e,
        path:
          r() < 0.3
            ? undefined
            : [
                { at: 0, x: 10, y: 10 },
                { at: int(1, 4) / 8, x: pick([10, 30]), y: 20 },
                { at: 0.75, x: 30, y: pick([20, 40]) },
              ],
      }));
    },
    () => {
      transition = pick([undefined, { type: 'fade', dur: 0.5 }, { type: 'push', dur: 1 }] as const);
    },
  ];
  forgetReusedFrameKeys();
  const before = placementReuses();
  for (let step = 0; step < 300; step++) {
    pick(edits)();
    const doc: Doc = {
      version: 2,
      meta,
      ...(camera ? { camera } : {}),
      elements: [...lists.top, { id: 'grp', type: 'composition', start: 1, end: 5, ...(transition ? { transition } : {}), elements: lists.inner }, nest],
      precomps: { child: { version: 2, meta: { ...meta, fps: childFps }, elements: lists.child } },
    };
    const theme = step % 7 ? 'light' : 'dark';
    const c = compile(doc, tokens);
    const order = Array.from({ length: c.frames }, (_, n) => n).sort(() => r() - 0.5);
    const warm = bakeFrameKeyer(c, theme);
    const saved = new Map(order.map((n) => [n, warm(n)] as const));
    forgetReusedFrameKeys();
    const cold = bakeFrameKeyer(compile(doc, tokens), theme);
    for (let n = 0; n < c.frames; n++) assert.equal(saved.get(n), cold(n), `step ${step} frame ${n}`);
    forgetReusedFrameKeys();
    for (let n = 0; n < c.frames; n++) bakeFrameKeyer(c, theme)(n);
  }
  const placed = placementReuses() - before;
  assert.ok(placed > 50, `placement reuse kept ${placed} frames`);
});
