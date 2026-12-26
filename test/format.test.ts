// A composition's format: its frame rate and size are chosen when it is made and can change later; the preview and the
// render both follow them.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { fitNested } from '../core/fit.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test('a new composition has the frame rate and size asked for, and they can change', async () => {
  const c = await run('new_composition', { name: 'vertical', title: '竖屏', width: 1080, height: 1920, fps: 60 });
  assert.equal(c.name, 'vertical');
  const tl = await run('timeline', { composition: 'vertical' });
  assert.equal(tl.fps, 60);
  assert.equal(tl.width, 1080);
  assert.equal(tl.height, 1920);
  assert.ok(tl.duration > 0);
  await assert.rejects(run('new_composition', { name: 'vertical', width: 1920, height: 1080, fps: 30 }), /exists already/);
  await assert.rejects(run('new_composition', { name: 'odd', width: 1921, height: 1080, fps: 30 }), /even/);
  await run('set_format', { composition: 'vertical', fps: 24 });
  assert.equal((await run('timeline', { composition: 'vertical' })).fps, 24);
  await run('set_format', { composition: 'vertical', width: 1920, height: 1080 });
  const t2 = await run('timeline', { composition: 'vertical' });
  assert.deepEqual([t2.width, t2.height, t2.fps], [1920, 1080, 24]);
  assert.equal((await run('info', {})).compositions.find((x: any) => x.name === 'vertical').fps, 24);
});

test('named formats: 16:9 at 720p to 4K, 9:16 for short video, 1:1, 4:5; an orientation turns them; any frame rate', async () => {
  const meta = async (input: Record<string, unknown>) => (await run('new_composition', input)).meta;
  assert.deepEqual(await meta({ name: 'f-2k', format: '2k' }), { width: 2560, height: 1440, fps: 30, duration: 5 });
  const v = await meta({ name: 'f-short', format: 'vertical', fps: 60 });
  assert.deepEqual([v.width, v.height, v.fps], [1080, 1920, 60]);
  const p = await meta({ name: 'f-4k-tall', format: '4k', orientation: 'portrait', fps: 29.97 });
  assert.deepEqual([p.width, p.height, p.fps], [2160, 3840, 29.97]);
  const f = await meta({ name: 'f-feed', format: 'portrait' });
  assert.deepEqual([f.width, f.height], [1080, 1350]);
  // width and height given win over the format; with neither, 1920×1080
  assert.deepEqual([(await meta({ name: 'f-own', format: '4k', width: 1000, height: 500 })).width], [1000]);
  assert.deepEqual([(await meta({ name: 'f-plain' })).width], [1920]);
  // a new composition paints no ground unless it is given one
  const ground = (name: string) => /background="([^"]*)"/.exec(fs.readFileSync(path.join(ctx.project.dir, `compositions/${name}.tsx`), 'utf8'))?.[1];
  assert.equal(ground('f-plain'), 'transparent');
  await run('new_composition', { name: 'f-ground', background: '{md.sys.color.surface-container}' });
  assert.equal(ground('f-ground'), '{md.sys.color.surface-container}');
  // a later change of format keeps the frame rate; turning keeps the resolution
  await run('set_format', { composition: 'f-short', orientation: 'landscape' });
  const t = await run('timeline', { composition: 'f-short' });
  assert.deepEqual([t.width, t.height, t.fps], [1920, 1080, 60]);
  await assert.rejects(run('new_composition', { name: 'f-bad', format: 'imax' }), /format/);
});

test('a crop is the part of a nested composition that is fitted into the box', () => {
  // the whole 200×100 picture in a 100×100 box: contain halves it and centres it
  assert.deepEqual(fitNested({}, 100, 100, 200, 100), { sx: 0.5, sy: 0.5, ox: 0, oy: 25, crop: null });
  // its right half (100×100) fills the box, shifted so the crop's corner lands on the box's
  const f = fitNested({ crop: { x: 100, y: 0, w: 100, h: 100 } }, 100, 100, 200, 100);
  assert.deepEqual([f.sx, f.sy, f.ox, f.oy], [1, 1, -100, 0]);
  // a crop past the picture is cut to it; one of nothing is none
  assert.deepEqual(fitNested({ crop: { x: 150, y: 0, w: 100, h: 100 } }, 50, 100, 200, 100).crop, { x: 150, y: 0, w: 50, h: 100 });
  assert.equal(fitNested({ crop: { x: 200, y: 0, w: 10, h: 10 } }, 50, 100, 200, 100).crop, null);
});
