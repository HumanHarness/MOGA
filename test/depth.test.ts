// Depth space (core/depth.ts): the projection, the lens blur, a focus that follows an element, shared nested
// compositions, the camera edited as an element "@camera" (edit_elements) and the data rules. The painted frames are in
// test/depth-render.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { cameraProps, camOf, depthIndex, lensBlur, linePieces, linePoints, nearFade, project, spaceOf, zAt, type Cam } from '../core/depth.ts';
import { lintDoc } from '../core/lint.ts';
import type { Doc } from '../core/types.ts';
import { readDoc } from '../core/collapse.ts';
import { onCard } from '../runtime/depth.ts';
import { tmpProject } from './helpers.ts';

const cam = (o: Partial<Cam> = {}): Cam => ({ x: 960, y: 540, zoom: 1, focus: 0, aperture: 30, z: 0, lens: 1200, ...o });

test('z 0 is life size; twice the lens away is half size, nearer things move more for the same offset', () => {
  assert.deepEqual(project(960, 540, 0, cam(), 1920, 1080), { d: 1200, s: 1, sx: 960, sy: 540 });
  const far = project(1160, 540, -1200, cam(), 1920, 1080);
  assert.equal(far.s, 0.5);
  assert.equal(far.sx, 1060);
  // pushing the camera in (lowering its z) brings everything closer
  assert.equal(project(960, 540, -1200, cam({ z: -600 }), 1920, 1080).s, 1200 / 1800);
  assert.ok(project(960, 540, 300, cam(), 1920, 1080).s > 1, 'a higher z is nearer');
});

test('the lens blurs away from focus, more in front than behind, and an element passing the camera fades out', () => {
  assert.equal(lensBlur(1200, cam()), 0);
  const behind = lensBlur(2400, cam()),
    front = lensBlur(700, cam());
  assert.ok(behind > 0 && front > behind);
  assert.ok(lensBlur(1e9, cam()) <= 30 + 1e-9, 'infinitely far is the aperture');
  assert.equal(nearFade(30, 1200), 0);
  assert.equal(nearFade(600, 1200), 1);
  assert.ok(Number(depthIndex(800)) > Number(depthIndex(2400)), 'nearer is drawn over farther');
});

const doc = (): Doc => ({
  version: 2,
  meta: { width: 1920, height: 1080, fps: 30, duration: 4 },
  camera: {
    props: { lens: 1200, aperture: 30, focus: '@title' },
    anim: [{ prop: 'focus', at: 1, dur: 1, to: '@hero', ease: { curve: 'inOutCubic', dur: 1 } as never }],
  },
  elements: [
    { id: 'shot', type: 'composition', space: 'shared', start: 0, end: 4, elements: [{ id: 'title', type: 'text', props: { text: 'Hi', z: 0 } }] },
    {
      id: 'hero',
      type: 'shape',
      props: { w: 100, h: 100, z: -3000 },
      anim: [{ prop: 'z', at: 0, dur: 4, to: -1000, ease: { bezier: [0, 0, 1, 1], dur: 4 } as never }],
    },
  ],
});

test('a focus on "@id" follows that element; a pull moves from one element to the other', () => {
  const c = MG.compile(doc(), {});
  const at = (t: number) => camOf(cameraProps(c.groups[0].camera!, t, t, c)).focus;
  assert.equal(at(0.5), 0);
  assert.ok(Math.abs(zAt(c, 'hero', 3)! + 1500) < 1e-6);
  // past the pull the focus is wherever the hero is now
  assert.equal(at(3), zAt(c, 'hero', 3));
  assert.equal(at(3.5), zAt(c, 'hero', 3.5));
  const mid = at(1.5);
  assert.ok(mid < 0 && mid > zAt(c, 'hero', 1.5)!);
});

test('a shared group is seen through the space it shares; a flat one through its own', () => {
  const c = MG.compile(doc(), {});
  const shot = MG.groupOf(c, 'shot')!;
  assert.equal(shot.shared, true);
  assert.equal(spaceOf(c, shot).id, '');
  const d = doc();
  delete d.elements![0].space;
  const flat = MG.compile(d, {});
  assert.equal(spaceOf(flat, MG.groupOf(flat, 'shot')!).id, 'shot');
});

test('a camera without a lens compiles as before: flat, z 0', () => {
  const c = MG.compile({ ...doc(), camera: { props: { zoom: 1.2 } } }, {});
  assert.deepEqual(camOf(cameraProps(c.groups[0].camera!, 0, 0, c)), { x: 960, y: 540, zoom: 1.2, focus: 0, aperture: 0, z: 0, lens: 0 });
});

test('lint: a focus on a missing element is an error, a shared group with its own look a warning', () => {
  const d = doc();
  d.camera!.props!.focus = '@nobody';
  d.elements![0].background = '{md.sys.color.surface}';
  const issues = lintDoc(MG.compile(d, {}));
  assert.ok(issues.some((i) => i.rule === 'depth/focus-unknown' && /nobody/.test(i.message)));
  assert.ok(issues.some((i) => i.rule === 'depth/shared-look' && i.layer === 'shot'));
  assert.ok(!lintDoc(MG.compile(doc(), {})).some((i) => i.rule.startsWith('depth/')));
});

test('edit_elements edits the camera as "@camera", keys a focus pull on an element and shares a nested composition', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'deep',
    composition: { ...doc(), camera: undefined, elements: doc().elements!.map((e) => ({ ...e, space: undefined })) },
  });
  const edit = (...elements: Record<string, unknown>[]) => run('edit_elements', { composition: 'deep', elements });
  const r = await edit(
    {
      element: '@camera',
      props: { lens: 1000, aperture: 24 },
      keyframes: {
        focus: [
          { t: 1, v: '@title' },
          { t: 1.5, v: '@hero', ease: 'linear' },
        ],
      },
    },
    { element: 'shot', space: 'shared' },
  );
  assert.deepEqual(r.elements[0].props, { lens: 1000, aperture: 24 });
  const saved = ctx.project.get('compositions', 'deep') as Doc;
  assert.equal(saved.elements![0].space, 'shared');
  assert.deepEqual(saved.camera!.anim, [{ prop: 'focus', from: '@title', to: '@hero', at: 1, dur: 0.5, ease: 'linear' }]);
  assert.ok(!lintDoc(ctx.project.compiled({ composition: 'deep' })).some((i) => i.rule.startsWith('depth/')));
  await assert.rejects(edit({ element: '@camera', props: { focus: '@nobody' } }), /names no element/);
  await assert.rejects(edit({ element: '@camera', props: { blur: 3 } }), /camera has no blur/);
  await assert.rejects(edit({ element: '@camera', start: 1 }), /camera has no start/);
  await assert.rejects(edit({ element: 'hero', space: 'shared' }), /not a nested composition/);
  await assert.rejects(edit({ element: 'shot', props: { space: 'shared' } }), /beside props/);
  await assert.rejects(edit({ element: 'shot@camera', props: { zoom: 2 } }), /shares the space/);
  await edit({ element: 'shot', space: 'flat' });
  assert.equal((ctx.project.get('compositions', 'deep') as Doc).elements![0].space, undefined);
});

test('tiltX and tiltY turn an element about its own axes in perspective; untilted adds nothing', async () => {
  const { tilt } = await import('../runtime/depth.ts');
  assert.equal(tilt({}, 1600), '');
  assert.equal(tilt({ tiltY: 70 }, 1600), 'perspective(1600.0px) rotateY(70deg) ');
  assert.equal(tilt({ tiltX: 20, tiltY: -10 }, 2000), 'perspective(2000.0px) rotateX(-20deg) rotateY(-10deg) ');
  const { propsOf } = await import('../core/props.ts');
  assert.ok(propsOf('composition').includes('tiltY') && propsOf('text').includes('tiltX'));
});

test('a composition element marked shared collapses: the elements of the composition it names join the outer space', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const card = (id: string, x: number, z: number) => ({ id, type: 'shape', props: { x, y: 540, w: 300, h: 200, fill: '#1e88e5', z } });
  await run('put_composition', {
    name: 'cards',
    composition: { version: 2, meta: { width: 1920, height: 1080, fps: 30, duration: 3 }, elements: [card('a', 600, -800), card('b', 1300, 200)] },
  });
  await run('put_composition', {
    name: 'world',
    composition: {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 5 },
      camera: { props: { lens: 1200 } },
      elements: [{ id: 'shot', type: 'composition', props: { composition: 'cards', start: 1, x: 960, y: 540 } }, card('hero', 960, -300)],
    },
  });
  await run('edit_elements', { composition: 'world', elements: [{ element: 'shot', space: 'shared' }] });
  const c = ctx.project.compiled({ composition: 'world' });
  const g = c.groups.find((x) => x.id === 'shot')!;
  assert.ok(g.shared);
  assert.deepEqual(
    g.layers.map((l) => [l.id, l.start, l.end, l.props.z]),
    [
      ['shot-a', 1, 4, -800],
      ['shot-b', 1, 4, 200],
    ],
  );
  assert.equal(spaceOf(c, g).id, '');
  await run('edit_elements', { composition: 'world', elements: [{ element: 'shot', props: { rate: 2 } }] });
  await assert.rejects(run('edit_elements', { composition: 'world', elements: [{ element: 'shot', space: 'shared' }] }), /cannot share/);
});

test('a shared composition whose sequence has an element attached to a part collapses with the attachment kept', async () => {
  // Its ids are prefixed in the outer space; the part an element is attached to is renamed with it, or reading the
  // collapsed document again finds no such part (found by the monkey).
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const part = (id: string) => ({ id, type: 'shape', dur: 1, props: { x: 600, y: 540, w: 300, h: 200, fill: '#1e88e5' } });
  await run('put_composition', {
    name: 'story',
    composition: {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 3 },
      elements: [
        {
          id: 'run',
          type: 'composition',
          sequence: true,
          elements: [part('a'), part('b'), { id: 'say', type: 'text', attach: { to: 'b', at: 0.5 }, props: { text: 'Hi', x: 600, y: 300 } }],
        },
      ],
    },
  });
  await run('put_composition', {
    name: 'world',
    composition: {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 5 },
      camera: { props: { lens: 1200 } },
      // brought in by a fade, so the transition compositor compiles the collapsed document once more
      elements: [{ id: 'shot', type: 'composition', transition: { type: 'fade', dur: 0.5 }, props: { composition: 'story', x: 960, y: 540 } }],
    },
  });
  await run('edit_elements', { composition: 'world', elements: [{ element: 'shot', space: 'shared' }] });
  const layers = ctx.project.compiled({ composition: 'world' }).groups.flatMap((g) => g.layers);
  assert.deepEqual(
    ['shot-a', 'shot-b', 'shot-say'].map((id) => {
      const l = layers.find((x) => x.id === id)!;
      return [id, l.start, l.end];
    }),
    [
      ['shot-a', 0, 1],
      ['shot-b', 1, 2],
      ['shot-say', 1.5, 2],
    ],
  );
  // the transition compositor reads the collapsed document again (transitionPictures): the same document
  const world = ctx.project.stageDoc('world');
  assert.deepEqual(readDoc(readDoc(world)).elements, readDoc(world).elements);
});

test('a shared composition element stands its shot where it is placed: x and y move its centre there, z sets it back', () => {
  const shot = {
    version: 2,
    meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
    elements: [
      {
        id: 'card',
        type: 'shape',
        props: { x: 600, y: 540, z: 100, w: 300, h: 200, fill: '#1e88e5' },
        anim: [
          { prop: 'x', from: 600, to: 800, at: 0, dur: 1 },
          { prop: 'y', to: '+40', at: 1, dur: 1 },
        ],
      },
      { id: 'bare', type: 'shape', props: { w: 10, h: 10, fill: '#000' } },
      { id: 'flat', type: 'composition', elements: [{ id: 'label', type: 'text', props: { text: 'Hi' } }] },
    ],
  };
  const world = {
    version: 2,
    meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
    camera: { props: { lens: 1200 } },
    elements: [
      { id: 'far', type: 'composition', space: 'shared', props: { composition: 'shot', x: 3960, y: 1540, z: -500 } },
      { id: 'home', type: 'composition', space: 'shared', props: { composition: 'shot', x: 960, y: 540 } },
    ],
    precomps: { shot },
  };
  const doc = readDoc(world as any) as Doc;
  const [far, home] = doc.elements!.map((g) => Object.fromEntries(g.elements!.map((e) => [e.id, e])));
  const at = (e: any) => [e.props.x, e.props.y, e.props.z];
  assert.deepEqual(at(far['far-card']), [3600, 1540, -400]);
  assert.deepEqual(
    far['far-card'].anim!.map((a) => [a.from, a.to]),
    [
      [3600, 3800],
      [undefined, '+40'],
    ],
  );
  assert.deepEqual(at(far['far-bare']), [3000, 1000, -500]);
  assert.deepEqual(at(far['far-flat']), [3960, 1540, -500]);
  // placed at the centre, as every shared composition element so far: nothing moves
  assert.deepEqual(at(home['home-card']), [600, 540, 100]);
  assert.deepEqual(at(home['home-bare']), [undefined, undefined, undefined]);
});

test('an element on a card turns with it as one plane, in its depth, and edit_elements puts it on one', async () => {
  const lay = (id: string, props: Record<string, unknown>, card?: string) => ({ id, type: 'shape', props, ...(card ? { card } : {}) }) as any;
  const bg = lay('bg', { x: 960, y: 540, w: 800, h: 400 });
  const title = lay('title', { x: 1160, y: 540, z: 0 }, 'bg');
  const layers = [bg, title];
  const at = (q: Record<string, unknown>) => onCard(title, { ...title.props }, layers, (m) => (m === bg ? { ...bg.props, ...q } : m.props));
  // at rest it is where it is
  assert.deepEqual([at({}).x, at({}).y, at({}).z, at({}).cardZ], [1160, 540, 0, 0]);
  // the card turns 90° about its vertical axis: the title, 200 px right of its centre, swings back 200 px
  const turned = at({ tiltY: 90 });
  assert.ok(Math.abs(turned.x - 960) < 1e-6 && Math.abs(turned.z + 200) < 1e-6 && turned.tiltY === 90 && turned.cardZ === 0);
  // the card travels, grows and fades: the title keeps its place on it
  const moved = at({ x: 1000, y: 600, z: -300, scale: 2, opacity: 0.5 });
  assert.deepEqual([moved.x, moved.y, moved.z, moved.scale, moved.opacity, moved.cardZ], [1400, 600, -300, 2, 0.5, -300]);
  // turned in its plane a quarter: right becomes down
  const spun = at({ rotate: 90 });
  assert.ok(Math.abs(spun.x - 960) < 1e-6 && Math.abs(spun.y - 740) < 1e-6 && spun.rotate === 90);
  // an element on no card, or on one that is not there, is left as it is
  assert.equal(
    onCard(bg, bg.props, layers, () => ({})),
    bg.props,
  );

  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'deck',
    composition: {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
      elements: [
        lay('bg', { x: 960, y: 540, w: 800, h: 400, fill: '#eee' }),
        lay('dot', { x: 800, y: 540, w: 40, h: 40, fill: '#000' }),
        { id: 'other', type: 'composition', elements: [lay('far', { x: 100, y: 100, w: 10, h: 10, fill: '#000' })] },
      ],
    },
  });
  const edit = (x: Record<string, unknown>) => run('edit_elements', { composition: 'deck', elements: [x] });
  await edit({ element: 'dot', card: 'bg' });
  assert.equal((ctx.project.get('compositions', 'deck') as Doc).elements![1].card, 'bg');
  await assert.rejects(edit({ element: 'bg', card: 'dot' }), /on a card itself/);
  await assert.rejects(edit({ element: 'dot', card: 'dot' }), /its own card/);
  await assert.rejects(edit({ element: 'far', card: 'bg' }), /not in the same group/);
  // moved into another group, an element would leave its card behind (and a card those on it): refused, by edit_elements
  // and by move_element; moved together they stay beside each other
  for (const id of ['dot', 'bg']) {
    await assert.rejects(edit({ element: id, into: 'other' }), /on the card "bg", which would not be beside it/);
    await assert.rejects(run('move_element', { composition: 'deck', element: id, into: 'other' }), /would not be beside it/);
  }
  await run('move_element', { composition: 'deck', elements: ['bg', 'dot'], into: 'other' });
  assert.deepEqual(
    (MG.findElement(ctx.project.get('compositions', 'deck') as Doc, 'other')!.el as any).elements.map((l: any) => [l.id, l.card ?? null]),
    [
      ['far', null],
      ['bg', null],
      ['dot', 'bg'],
    ],
  );
  await run('move_element', { composition: 'deck', elements: ['bg', 'dot'], into: '' });
  await edit({ element: 'dot', card: null });
  assert.equal((ctx.project.get('compositions', 'deck') as Doc).elements![1].card, undefined);
  // lint names a card that is not there
  const bad = lintDoc(
    MG.compile({ version: 2, meta: { width: 1920, height: 1080, fps: 30, duration: 1 }, elements: [lay('a', { x: 1 }, 'ghost')] } as Doc, {}),
  );
  assert.ok(bad.some((i: { rule: string }) => i.rule === 'depth/card-unknown'));
});

test('a line in depth is drawn in pieces of about equal length, and draw shows a part of it', () => {
  assert.equal(linePoints([[0, 0]]), null, 'one point is no line');
  assert.deepEqual(
    linePoints([
      [0, 0],
      [10, 0, 5],
    ]),
    [
      [0, 0, 0],
      [10, 0, 5],
    ],
    'z is 0 when left out',
  );
  const line = [
    [0, 0, 0],
    [300, 0, -200],
    [600, 0, 0],
  ];
  const all = linePieces(line);
  assert.ok(all.length > 5 && all.every(Boolean), 'the whole line shows, in pieces');
  assert.deepEqual(all[0]![0], [0, 0, 0]);
  assert.deepEqual(all.at(-1)!.at(-1), [600, 0, 0], 'it runs from the first point to the last');
  // the curve passes through its points, so its middle piece is far back
  const mid = all[Math.floor(all.length / 2)]!;
  assert.ok(
    mid.some((p) => p[2]! < -190),
    'the curve passes through the middle point',
  );
  const half = linePieces(line, 0.5);
  assert.equal(half.length, all.length, 'as many pieces whatever shows, so the drawing keeps its parts');
  assert.ok(half[0] && !half.at(-1), 'draw 0.5 shows the first half');
  const tail = linePieces(line, 0.2, 0.8);
  assert.ok(!tail[0] && tail.at(-1), 'drawStart 0.8 shows the last fifth');
});

test('a camera rolled clockwise sees the world turned the other way about the frame centre', () => {
  const cam: Cam = { x: 0, y: 0, zoom: 1, focus: 0, aperture: 0, z: 0, lens: 1000, roll: 90 };
  const q = project(100, 0, 0, cam, 1920, 1080);
  assert.ok(Math.abs(q.sx - 960) < 1e-6 && Math.abs(q.sy - (540 - 100)) < 1e-6, `a point right of centre is seen above it (${q.sx}, ${q.sy})`);
  assert.equal(camOf({ x: 0, y: 0, roll: 12 }).roll, 12);
});

test('a camera with a shutter streaks what it pans past and leaves what it follows sharp', async () => {
  const { streak } = await import('../runtime/depth.ts');
  const l = { id: 'a' } as any;
  const cam = { x: 100, y: 0, zoom: 1, focus: 0, aperture: 0, z: 0, lens: 1600, shutter: 180 };
  const prev = { ...cam, x: 0 };
  // the camera moved 100 px right while the shutter was open: what stood still crossed the frame 100 px to the left
  const [dx, dy] = streak(l, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, cam, prev, 1920, 1080);
  assert.ok(Math.abs(dx + 100) < 1e-9 && dy === 0);
  assert.deepEqual(streak(l, { x: 100, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, cam, prev, 1920, 1080), [0, 0]);
});

test('lint: a focus left far from everything on screen is out of focus; on the card it is not', () => {
  const at = (focus: number) => {
    const d: Doc = {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
      camera: { props: { lens: 1600, aperture: 5, focus } },
      elements: [{ id: 'card', type: 'shape', props: { x: 960, y: 540, w: 1200, h: 700, z: 0 } }],
    };
    return lintDoc(MG.compile(d, {})).filter((i) => i.rule === 'depth/out-of-focus');
  };
  assert.equal(at(0).length, 0);
  const far = at(2400);
  assert.equal(far.length, 1);
  assert.match(far[0].message, /0\.00–2\.00 s/);
});

test('lint: a card the camera flies right past while it fills the frame sweeps the lens; one that fades first does not', () => {
  const at = (fade: boolean) => {
    const d: Doc = {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
      camera: { props: { lens: 1600, z: 0 }, anim: [{ prop: 'z', at: 0, dur: 2, to: -3000, ease: 'linear' }] },
      elements: [
        {
          id: 'card',
          type: 'shape',
          props: { x: 960, y: 540, w: 1600, h: 900, z: -2000, fill: '#eee', opacity: 1 },
          ...(fade ? { anim: [{ prop: 'opacity', at: 0.2, dur: 0.3, to: 0, ease: 'linear' }] } : {}),
        },
      ],
    };
    return lintDoc(MG.compile(d, {})).filter((i) => i.rule === 'depth/lens-sweep');
  };
  assert.equal(at(false).length, 1);
  assert.equal(at(true).length, 0);
});
