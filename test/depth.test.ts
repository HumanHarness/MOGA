// Depth space (core/depth.ts): the projection, the lens blur, a focus that follows an element, shared nested
// compositions, the camera edited as an element "@camera" (edit_elements) and the data rules. The painted frames are in
// test/depth-render.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { cameraProps, camOf, depthIndex, lensBlur, nearFade, project, spaceOf, zAt, type Cam } from '../core/depth.ts';
import { lintDoc } from '../core/lint.ts';
import type { Doc } from '../core/types.ts';
import { readDoc } from '../core/collapse.ts';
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
  // placed at the centre, as every shared composition element so far: nothing moves
  assert.deepEqual(at(home['home-card']), [600, 540, 100]);
  assert.deepEqual(at(home['home-bare']), [undefined, undefined, undefined]);
});
