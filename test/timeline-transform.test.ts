// The transform box on the frame (docs/decisions/timeline.md §7.19): transform_elements moves, scales and turns elements
// around a pivot, or moves one's anchor without moving it on the frame; a keyframed value gets a keyframe at the moment
// shown, one without changes where it rests; one change, one undo. And the box math the Studio and the wgpu engine share.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { apply, inQuad, invert, multiply, placementMatrix, quadOf, type PreviewBox } from '../core/preview-boxes.ts';
import { centreMove, changed, dragTo, fitChange, grab, handleBox, handles, placementOf, turnHandle } from '../core/transform-gesture.ts';
import type { Doc } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 200, height: 100, fps: 10, duration: 10 };
const el = (id: string) => (ctx.project.get('compositions', 'tf') as Doc).elements!.find((e) => e.id === id)!;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} ≈ ${b}`);

test('transform_elements: move, scale and turn around a pivot; keyframed values get a keyframe; one undo', async () => {
  await run('put_composition', {
    name: 'tf',
    composition: {
      version: 2,
      meta,
      elements: [
        { id: 'a', type: 'shape', props: { x: 50, y: 50, w: 20, h: 20 } },
        { id: 'b', type: 'shape', props: { x: 150, y: 50, w: 20, h: 20 } },
        { id: 'k', type: 'shape', start: 1, props: { x: 0, y: 50, w: 10, h: 10 }, anim: [{ prop: 'x', from: 0, to: 100, at: 0, dur: 4, ease: 'linear' }] },
        {
          id: 'e',
          type: 'shape',
          start: 0,
          end: 2,
          props: { x: 0, y: 0, w: 10, h: 10 },
          anim: [{ prop: 'x', from: 0, to: 100, at: 0, dur: 2, ease: 'linear' }],
        },
        { id: 'g', type: 'composition', elements: [{ id: 'inner', type: 'shape', props: { x: 1, y: 1, w: 2, h: 2 } }] },
      ],
    },
  });
  await run('transform_elements', { composition: 'tf', elements: ['a'], at: 0, move: { x: 10, y: -5 } });
  assert.deepEqual([el('a').props!.x, el('a').props!.y], [60, 45]);
  // a and b turned a quarter clockwise and doubled around the point between them
  await run('transform_elements', { composition: 'tf', elements: ['a', 'b'], at: 0, scale: 2, rotate: 90, pivot: { x: 100, y: 50 } });
  near(el('a').props!.x as number, 110);
  near(el('a').props!.y as number, -30);
  near(el('b').props!.x as number, 100);
  near(el('b').props!.y as number, 150);
  assert.deepEqual([el('b').props!.scale, el('b').props!.rotate], [2, 90]);
  await run('undo', {});
  assert.deepEqual([el('a').props!.x, el('b').props!.x, el('b').props!.scale], [60, 150, undefined]);
  // k's x is keyframed: at 3 s (2 s into k, x = 50 there) a keyframe goes in with 50 + 20; y rests where it is
  await run('transform_elements', { composition: 'tf', elements: ['k'], at: 3, move: { x: 20, y: 5 } });
  const xs = el('k').anim!.filter((s) => s.prop === 'x');
  assert.deepEqual(
    xs.map((s) => [s.at, s.from, s.to]),
    [
      [0, 0, 70],
      [2, 70, 100],
    ],
  );
  assert.equal(el('k').props!.y, 55);
  // at e's very end, where its last keyframe is: that keyframe moves
  await run('transform_elements', { composition: 'tf', elements: ['e'], at: 2, move: { x: 10, y: 0 } });
  assert.deepEqual(
    el('e')
      .anim!.filter((s) => s.prop === 'x')
      .map((s) => [s.at, s.from, s.to]),
    [[0, 0, 110]],
  );
  await assert.rejects(run('transform_elements', { composition: 'tf', elements: ['e'], at: 2.5, move: { x: 1, y: 0 } }), /not drawn at 2.5s/);
  await assert.rejects(run('transform_elements', { composition: 'tf', elements: ['k'], at: 0.5, move: { x: 1, y: 0 } }), /not drawn at 0.5s/);
  await assert.rejects(run('transform_elements', { composition: 'tf', elements: ['inner'], at: 0, move: { x: 1, y: 0 } }), /inside a group/);
  await assert.rejects(run('transform_elements', { composition: 'tf', elements: ['b'], at: 0, stretch: { x: 2 } }), /for a TSX composition/);
  await assert.rejects(run('transform_elements', { composition: 'tf', elements: ['a'], at: 0 }), /takes move, scale, rotate or anchor/);
});

test('transform_elements anchor: the anchor moves, the element stays where it is drawn', async () => {
  await run('put_composition', {
    name: 'tf',
    composition: { version: 2, meta, elements: [{ id: 'r', type: 'shape', props: { x: 100, y: 50, w: 40, h: 20, scale: 2, rotate: 90 } }] },
  });
  const before = (p: Record<string, number>) => placementMatrix({ anchorX: 20, anchorY: 10, ...p } as never);
  const m0 = before(el('r').props as never);
  await run('transform_elements', { composition: 'tf', elements: ['r'], at: 0, anchor: { x: 0, y: 0 } });
  const p = el('r').props as Record<string, number>;
  assert.deepEqual([p.anchorX, p.anchorY], [0, 0]);
  const m1 = placementMatrix(p as never);
  // every corner is where it was
  for (const [a, b] of quadOf(m0, 40, 20).map((q, k) => [q, quadOf(m1, 40, 20)[k]!] as const)) {
    near(a[0], b[0]);
    near(a[1], b[1]);
  }
  await assert.rejects(
    run('transform_elements', { composition: 'tf', elements: ['r'], at: 0, anchor: { x: 0, y: 0 }, move: { x: 1, y: 1 } }),
    /anchor goes alone/,
  );
});

test('preview box math: placement, inverse, quads', () => {
  const m = placementMatrix({ x: 100, y: 50, scale: 2, rotate: 90, anchorX: 20, anchorY: 10 });
  assert.deepEqual(
    apply(m, [20, 10]).map((v) => Math.round(v)),
    [100, 50],
  );
  // the top-left corner, (−20, −10) from the anchor, scaled 2 and turned clockwise a quarter: (+20, −40)
  assert.deepEqual(
    apply(m, [0, 0]).map((v) => Math.round(v)),
    [120, 10],
  );
  const back = multiply(invert(m)!, m);
  assert.deepEqual(
    back.map((v) => Math.round(v * 1e6) / 1e6 || 0),
    [1, 0, 0, 1, 0, 0],
  );
  const q = quadOf(m, 40, 20);
  assert.ok(inQuad(q, [100, 50]));
  assert.ok(!inQuad(q, [100, 100]));
});

test('transform box gestures: what a press takes hold of, and what a drag changes', () => {
  // a 40 × 20 box with its anchor at its centre, drawn at (100, 50), not turned
  const box = (id: string, x: number, y: number): PreviewBox => {
    const matrix = placementMatrix({ x, y, scale: 1, rotate: 0, anchorX: 20, anchorY: 10 });
    return { id, w: 40, h: 20, anchorX: 20, anchorY: 10, matrix, quad: quadOf(matrix, 40, 20), parent: [1, 0, 0, 1, 0, 0], flat: true, visible: true };
  };
  const a = box('a', 100, 50);
  const frame = { w: 200, h: 100 };
  assert.deepEqual(grab([a], [100, 50], 4, true), { kind: 'anchor' });
  // without ⌘ or Ctrl, a press on the anchor moves the element, as After Effects' selection tool does
  assert.deepEqual(grab([a], [100, 50], 4), { kind: 'move' });
  assert.deepEqual(grab([a], [120, 60], 4), { kind: 'scale', hx: 1, hy: 1 });
  assert.deepEqual(grab([a], [90, 45], 4), { kind: 'move' });
  assert.deepEqual(grab([a], [125, 64], 4), { kind: 'rotate' });
  assert.equal(grab([a], [10, 10], 4), null);
  // the turn handle: 24 px out from the top edge's middle, square to it, and turning with the box
  assert.deepEqual(turnHandle(a, 24).at, [100, 16]);
  assert.deepEqual(grab([a], [100, 17], 4, false, 24), { kind: 'rotate' });
  assert.equal(grab([a], [100, 17], 4), null);
  const turned = (() => {
    const matrix = placementMatrix({ x: 100, y: 50, scale: 1, rotate: 90, anchorX: 20, anchorY: 10 });
    return { ...a, matrix, quad: quadOf(matrix, 40, 20) };
  })();
  const out = turnHandle(turned, 24).at;
  assert.ok(Math.abs(out[0] - 134) < 1e-9 && Math.abs(out[1] - 50) < 1e-9, `turned a quarter, the handle is to the right: ${out}`);
  // a move snaps its left edge (80) to the frame's centre (100) when it comes within reach
  const m = dragTo([a], { kind: 'move' }, [100, 50], [117, 50], {}, [], frame, 4);
  assert.deepEqual(m.change.move, { x: 20, y: 0 });
  assert.ok(m.guides.some((g) => g.axis === 'x' && g.at === 100));
  // with snapping off (the magnet, or ⌘/Ctrl held) the same move goes where the pointer does, with no line
  const free = dragTo([a], { kind: 'move' }, [100, 50], [117, 50], { snap: false }, [], frame, 4);
  assert.deepEqual(free.change.move, { x: 17, y: 0 });
  assert.deepEqual(free.guides, []);
  // centred on the frame (200 × 100): the box as drawn, across, down or both
  const off = box('off', 30, 20);
  assert.deepEqual(centreMove([off], frame).move, { x: 70, y: 30 });
  assert.deepEqual(centreMove([off], frame, 'x').move, { x: 70, y: 0 });
  assert.deepEqual(centreMove([off], frame, 'y').move, { x: 0, y: 30 });
  const [mid] = changed([turned], centreMove([turned], frame));
  const tb = mid!.quad;
  near((Math.min(...tb.map((q) => q[0])) + Math.max(...tb.map((q) => q[0]))) / 2, 100);
  near((Math.min(...tb.map((q) => q[1])) + Math.max(...tb.map((q) => q[1]))) / 2, 50);
  // Shift keeps to the axis moved along more
  assert.equal(dragTo([a], { kind: 'move' }, [100, 50], [130, 57], { shift: true }, [], frame, 1).change.move!.y, 0);
  // the bottom-right handle dragged twice as far from the top-left: scale 2 around the top-left (80, 40)
  const s = dragTo([a], { kind: 'scale', hx: 1, hy: 1 }, [120, 60], [160, 80], {}, [], frame, 4);
  assert.deepEqual(s.change, { scale: 2, pivot: { x: 80, y: 40 } });
  const [big] = changed([a], s.change);
  assert.deepEqual(big!.quad[0], [80, 40]);
  assert.deepEqual(big!.quad[2], [160, 80]);
  // Alt scales from the centre
  assert.deepEqual(dragTo([a], { kind: 'scale', hx: 1, hy: 1 }, [120, 60], [140, 70], { alt: true }, [], frame, 4).change, {
    scale: 2,
    pivot: { x: 100, y: 50 },
  });
  // a side handle stretches its own axis alone, from the side across (Alt: the centre)
  assert.deepEqual(dragTo([a], { kind: 'scale', hx: 1, hy: 0 }, [120, 50], [140, 50], { alt: true }, [], frame, 4).change, {
    stretch: { x: 2 },
    pivot: { x: 100, y: 50 },
  });
  const side = dragTo([a], { kind: 'scale', hx: 0, hy: -1 }, [100, 40], [100, 20], {}, [], frame, 4).change;
  assert.deepEqual(side, { stretch: { y: 2 }, pivot: { x: 100, y: 60 } });
  assert.deepEqual(changed([a], side)[0]!.quad[0], [80, 20]);
  assert.deepEqual(placementOf(changed([a], side)[0]!), { x: 100, y: 40, scale: 1, scaleX: 1, scaleY: 2, rotate: 0, anchorX: 20, anchorY: 10 });
  // Shift on a corner scales each axis on its own
  assert.deepEqual(dragTo([a], { kind: 'scale', hx: 1, hy: 1 }, [120, 60], [200, 60], { shift: true }, [], frame, 4).change, {
    stretch: { x: 3, y: 1 },
    pivot: { x: 80, y: 40 },
  });
  // turned a quarter, its own x runs down the frame: a stretch of it makes it taller on the frame
  const turnedM = placementMatrix({ x: 100, y: 50, scale: 1, rotate: 90, anchorX: 20, anchorY: 10 });
  const quarter: PreviewBox = { ...a, matrix: turnedM, quad: quadOf(turnedM, 40, 20) };
  const tall = changed([quarter], { stretch: { x: 2 }, pivot: { x: 100, y: 50 } })[0]!;
  assert.deepEqual(
    tall.quad.map((p) => p.map((v) => Math.round(v))),
    [
      [110, 10],
      [110, 90],
      [90, 90],
      [90, 10],
    ],
  );
  // turning around the anchor; Shift lands on 15°
  const r = dragTo([a], { kind: 'rotate' }, [130, 50], [130, 60], { shift: true }, [], frame, 4);
  assert.equal(r.change.rotate, 15);
  assert.deepEqual(r.change.pivot, { x: 100, y: 50 });
  // the anchor dragged onto the top-left corner snaps there, in the element's own pixels
  assert.deepEqual(dragTo([a], { kind: 'anchor' }, [100, 50], [81, 41], {}, [], frame, 4).change, { anchor: { x: 0, y: 0 } });
  // two elements: one box around both, turned around its centre
  const b = box('b', 160, 50);
  assert.deepEqual(handleBox([a, b]).quad[0], [80, 40]);
  assert.equal(grab([a, b], [100, 50], 4)!.kind, 'move');
  assert.deepEqual(dragTo([a, b], { kind: 'rotate' }, [190, 50], [130, 80], {}, [], frame, 4).change.pivot, { x: 130, y: 50 });
  assert.equal(placementOf(changed([b], { rotate: 90, pivot: { x: 130, y: 50 } })[0]!).y, 80);
});

test('a thin box keeps its corner and side handles, and a press in its middle moves it', () => {
  const matrix = placementMatrix({ x: 100, y: 50, scale: 1, rotate: 0, anchorX: 100, anchorY: 3 });
  const thin: PreviewBox = {
    id: 't',
    w: 200,
    h: 6,
    anchorX: 100,
    anchorY: 3,
    matrix,
    quad: quadOf(matrix, 200, 6),
    parent: [1, 0, 0, 1, 0, 0],
    flat: true,
    visible: true,
  };
  assert.deepEqual(
    handles(thin, 4).map((h) => [h.hx, h.hy]),
    [
      [-1, -1],
      [1, -1],
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ],
  );
  assert.deepEqual(grab([thin], [100, 50], 4), { kind: 'move' });
});

test('transform_elements under a camera: a move on the frame is worked out in the space x and y are in', async () => {
  await run('put_composition', {
    name: 'tf',
    composition: { version: 2, meta, elements: [{ id: 'c', type: 'shape', props: { x: 100, y: 50, w: 10, h: 10 } }] },
  });
  // a camera zoomed 2× about (100, 50): 20 frame pixels right is 10 in its space; a pivot on the frame maps back too
  const space = [2, 0, 0, 2, -100, -50];
  await run('transform_elements', { composition: 'tf', elements: ['c'], at: 0, move: { x: 20, y: 0 }, spaces: { c: space } });
  assert.deepEqual([el('c').props!.x, el('c').props!.y], [110, 50]);
  await run('transform_elements', { composition: 'tf', elements: ['c'], at: 0, scale: 2, pivot: { x: 100, y: 50 }, spaces: { c: space } });
  // the pivot (100, 50) on the frame is (100, 50) in the space too: x goes from 10 right of it to 20
  assert.deepEqual([el('c').props!.x, el('c').props!.scale], [120, 2]);
});

test('fit to the frame: each picked element stretched to fill it, or as wide or as tall as it with its shape kept, centred', () => {
  const frame = { w: 200, h: 100 };
  // a 40 × 20 box drawn at scale 0.5 with its anchor at its top left, off centre
  const at = (id: string, x: number, y: number, rotate = 0, w = 40, h = 20): PreviewBox => {
    const matrix = placementMatrix({ x, y, scale: 0.5, rotate, anchorX: 0, anchorY: 0 });
    return { id, w, h, anchorX: 0, anchorY: 0, matrix, quad: quadOf(matrix, w, h), parent: [1, 0, 0, 1, 0, 0], flat: true, visible: true };
  };
  const bounds = (b: PreviewBox) => {
    const xs = b.quad.map((q) => q[0]),
      ys = b.quad.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const a = at('a', 10, 70);
  const tall = at('tall', 150, 5, 0, 10, 40);
  const same = (got: number[], want: number[]) => got.forEach((v, i) => near(v, want[i]!));
  // fill: its x and y scaled apart, so it covers the frame exactly
  const fill = fitChange([a, tall], frame, 'fill')!;
  assert.deepEqual(fill.each!.a!.stretch, { x: 10, y: 10 });
  const [fa, ft] = changed([a, tall], fill);
  same(bounds(fa!), [0, 0, 200, 100]);
  same(bounds(ft!), [0, 0, 200, 100]);
  // width: 2:1 keeps its shape, as wide as the frame, centred; the tall one overflows top and bottom
  const [wa, wt] = changed([a, tall], fitChange([a, tall], frame, 'width')!);
  same(bounds(wa!), [0, 0, 200, 100]);
  same(bounds(wt!), [0, -350, 200, 450]);
  // height: as tall as the frame, centred across
  const [ha, ht] = changed([a, tall], fitChange([a, tall], frame, 'height')!);
  same(bounds(ha!), [0, 0, 200, 100]);
  same(bounds(ht!), [87.5, 0, 112.5, 100]);
  // a turned element's own width is fitted, about its middle, which lands on the frame's
  const [tw] = changed([at('t', 40, 40, 90)], fitChange([at('t', 40, 40, 90)], frame, 'width')!);
  same(bounds(tw!), [50, -50, 150, 150]);
  // nothing to fit with no size
  assert.equal(fitChange([at('z', 0, 0, 0, 0, 20)], frame, 'fill'), null);
});
