// Depth space (core/depth.ts): the projection, a focus that follows an element, shared nested
// compositions, the camera edited as an element "@camera" (edit_elements) and the data rules. The painted frames are in
// test/depth-render.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { cameraProps, camOf, project, spaceOf, zAt, type Cam } from '../core/depth.ts';
import type { Doc } from '../core/types.ts';
import { readDoc } from '../core/collapse.ts';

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

test('a camera rolled clockwise sees the world turned the other way about the frame centre', () => {
  const cam: Cam = { x: 0, y: 0, zoom: 1, focus: 0, aperture: 0, z: 0, lens: 1000, roll: 90 };
  const q = project(100, 0, 0, cam, 1920, 1080);
  assert.ok(Math.abs(q.sx - 960) < 1e-6 && Math.abs(q.sy - (540 - 100)) < 1e-6, `a point right of centre is seen above it (${q.sx}, ${q.sy})`);
  assert.equal(camOf({ x: 0, y: 0, roll: 12 }).roll, 12);
});
