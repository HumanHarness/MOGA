// A composition element's crop (core/fit.ts): only the region shows, fitted into the box; and a small composition
// (a 40×40 icon) renders at its own size.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const { PNG } = await import('pngjs');
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

type Pic = { data: Buffer; width: number; height: number };
const rgb = (p: Pic, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];
const png = (file: string): Pic => PNG.sync.read(fs.readFileSync(path.resolve(ctx.project.dir, file)));
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 8);
const quad = (id: string, x: number, y: number, fill: string) => ({ id, type: 'shape', props: { x, y, w: 100, h: 100, fill } });
const RED = [255, 0, 0],
  GREEN = [0, 255, 0],
  BLUE = [0, 0, 255],
  WHITE = [255, 255, 255];

test('a crop shows only its region of the nested composition, scaled into the box', async () => {
  // four quadrants: red, green over blue, white
  await run('put_composition', {
    name: 'quads',
    composition: {
      version: 2,
      meta: { width: 200, height: 200, fps: 30, duration: 1, background: 'transparent' },
      elements: [quad('r', 50, 50, '#ff0000'), quad('g', 150, 50, '#00ff00'), quad('b', 50, 150, '#0000ff'), quad('w', 150, 150, '#ffffff')],
    },
  });
  await run('put_composition', {
    name: 'cropped',
    composition: { version: 2, meta: { width: 640, height: 360, fps: 30, duration: 1, background: '#000000' }, elements: [] },
  });
  // the green quadrant, filling a 300×300 box at the frame centre
  const nested = await run('nest_composition', { composition: 'cropped', nested: 'quads', w: 300, h: 300, crop: { x: 100, y: 0, w: 100, h: 100 } });
  assert.deepEqual(nested.box, { x: 320, y: 180, w: 300, h: 300 });
  const [s] = await run('still', { composition: 'cropped', t: [0.5] });
  const p = png(s.file);
  for (const [x, y] of [
    [175, 35],
    [320, 180],
    [465, 325],
  ])
    assert.ok(near(rgb(p, x, y), GREEN), `green at ${x},${y}, not ${rgb(p, x, y)}`);
  // outside the box, and nothing of the other quadrants anywhere
  assert.ok(near(rgb(p, 100, 180), [0, 0, 0]), `black beside the box, not ${rgb(p, 100, 180)}`);
  for (let x = 0; x < p.width; x += 7)
    for (let y = 0; y < p.height; y += 7) for (const c of [RED, BLUE, WHITE]) assert.ok(!near(rgb(p, x, y), c), `${c} shows at ${x},${y}`);
});

test('lint names a crop outside the nested composition', async () => {
  await run('nest_composition', { composition: 'cropped', nested: 'quads', id: 'off', crop: { x: 150, y: 0, w: 100, h: 100 } });
  const lint = await run('lint', { composition: 'cropped' });
  assert.ok(lint.issues.some((x: any) => x.rule === 'composition/crop' && x.element === 'off'));
  // its default box is the part that shows
  const l = ctx.project
    .compiled({ composition: 'cropped' })
    .groups.flatMap((g) => g.layers)
    .find((x) => x.id === 'off')!;
  assert.deepEqual([l.props.w, l.props.h], [50, 100]);
});

test('a 40×40 composition renders and exports at its own size', async () => {
  await run('new_composition', { name: 'icon', width: 40, height: 40, duration: 1, background: '#ff0000' });
  const v = await run('render', { composition: 'icon', quality: 'draft' });
  const [w, h] = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, v.out),
  ])
    .toString()
    .trim()
    .split(',')
    .map(Number);
  assert.deepEqual([w, h], [40, 40]);
  const [s] = await run('still', { composition: 'icon', t: [0.5] });
  const p = png(s.file);
  assert.deepEqual([p.width, p.height], [40, 40]);
  assert.ok(near(rgb(p, 20, 20), RED));
});
