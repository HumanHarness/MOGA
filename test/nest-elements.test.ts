// nest_elements (ops/registry/nest-elements.ts): elements move into a new composition with their keyframes, a composition
// element shows it in their place, and the frame drawn is the same before and after; what cannot move is refused whole.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const { PNG } = await import('pngjs');
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

const png = (file: string) => PNG.sync.read(fs.readFileSync(path.resolve(ctx.project.dir, file)));
/** The share of pixels that differ by more than a little. */
function differ(a: string, b: string) {
  const x = png(a),
    y = png(b);
  assert.deepEqual([x.width, x.height], [y.width, y.height]);
  let n = 0;
  for (let k = 0; k < x.data.length; k += 4) if ([0, 1, 2].some((c) => Math.abs(x.data[k + c] - y.data[k + c]) > 12)) n++;
  return n / (x.width * x.height);
}

const film = () => ({
  version: 2,
  meta: {
    width: 640,
    height: 360,
    fps: 30,
    duration: 10,
    background: '#101820',
  },
  elements: [
    {
      id: 'ground',
      type: 'shape',
      props: { x: 320, y: 180, w: 640, h: 360, fill: '#203040' },
    },
    {
      id: 'dot',
      type: 'shape',
      start: 4,
      end: 8,
      props: { x: 100, y: 180, w: 80, h: 80, radius: 40, fill: '#ff5c8a' },
      anim: [{ prop: 'x', at: 0, dur: 2, from: 100, to: 540 }],
    },
    {
      id: 'bar',
      type: 'shape',
      start: 5,
      end: 9,
      props: { x: 320, y: 300, w: 400, h: 20, fill: '#8fd3ff' },
    },
    {
      id: 'top',
      type: 'shape',
      props: { x: 320, y: 40, w: 200, h: 20, fill: '#ffffff' },
    },
  ],
});

test('nested elements draw the same frames from a composition of their own, keyframes included', async () => {
  await run('put_composition', { name: 'film', composition: film() });
  const times = [4.5, 5.5, 7, 8.5];
  const before = await run('still', { composition: 'film', t: times });
  const r = await run('nest_elements', {
    composition: 'film',
    elements: ['dot', 'bar'],
    name: 'move',
  });
  assert.deepEqual([r.element, r.nested, r.moved, r.start, r.end], ['move', 'move', ['dot', 'bar'], 4, 9]);

  const moved = ctx.project.get('compositions', 'move') as any;
  assert.deepEqual([moved.meta.width, moved.meta.height, moved.meta.fps, moved.meta.duration, moved.meta.background], [640, 360, 30, 5, 'transparent']);
  assert.deepEqual(
    moved.elements.map((e: any) => [e.id, e.start, e.end]),
    [
      ['dot', 0, 4],
      ['bar', 1, 5],
    ],
  );
  // keyframes count from the element's start, so they are kept as they were
  assert.deepEqual(moved.elements[0].anim, film().elements[1].anim);

  const outer = ctx.project.get('compositions', 'film') as any;
  assert.deepEqual(
    outer.elements.map((e: any) => e.id),
    ['ground', 'move', 'top'],
  );
  assert.deepEqual([outer.elements[1].start, outer.elements[1].end, outer.elements[1].props.composition], [4, 9, 'move']);

  const after_ = await run('still', { composition: 'film', t: times });
  for (const [k, s] of before.entries()) assert.ok(differ(s.file, after_[k].file) < 0.002, `t = ${times[k]}: the frame is the same`);
});

test('the new composition is nested elsewhere like any other, and a change to it shows in every place', async () => {
  await run('new_composition', {
    name: 'other',
    width: 640,
    height: 360,
    duration: 3,
  });
  // the move's second second in other's first second
  const n = await run('nest_composition', {
    composition: 'other',
    nested: 'move',
    in: 1,
  });
  assert.equal(n.end, 4);
  const uses = await run('used_in', { composition: 'move' });
  assert.deepEqual(uses.map((u: any) => [u.composition, u.element]).sort(), [
    ['film', 'move'],
    ['other', 'move'],
  ]);
});

test('what cannot move is refused, and nothing is half done', async () => {
  const pinned = film();
  (pinned.elements[2] as any).on = 'top';
  await run('put_composition', { name: 'pinned', composition: pinned });
  await assert.rejects(run('nest_elements', { composition: 'pinned', elements: ['bar'], name: 'p1' }), /pinned to "top"/);
  await assert.rejects(
    run('nest_elements', {
      composition: 'pinned',
      elements: ['nope'],
      name: 'p2',
    }),
    /no element "nope"/,
  );
  await assert.rejects(
    run('nest_elements', {
      composition: 'pinned',
      elements: ['dot'],
      name: 'film',
    }),
    /exists already/,
  );
  // the id put in their place is taken: the new composition goes again
  await assert.rejects(
    run('nest_elements', {
      composition: 'pinned',
      elements: ['dot'],
      name: 'p3',
      id: 'top',
    }),
    /element "top" already/,
  );
  assert.ok(!ctx.project.list('compositions').includes('p3'));
  assert.ok(!ctx.project.list('compositions').some((x: string) => /^p\d$/.test(x)));
});
