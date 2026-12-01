// A composition's format: its frame rate and size are chosen when it is made and can change later; the preview and the
// render both follow them.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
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
