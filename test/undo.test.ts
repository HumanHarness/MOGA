// Undo and redo: the last change, whoever made it (a person in the Studio or an agent), goes back, and comes back again.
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
const size = () =>
  ctx.project
    .get('compositions', 'teaser')
    .scenes!.find((s) => s.id === 'endcard')!
    .layers!.find((l) => l.id === 'logo')!.props?.fontSize;

test('undo takes back the last change, redo puts it back, a new change clears what could be redone', async () => {
  const was = size();
  await run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 200 } });
  await run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 240 } });
  assert.equal(size(), 240);
  const u = await run('undo', {});
  assert.equal(size(), 200);
  assert.match(u.message, /撤回/);
  await run('undo', {});
  assert.equal(size(), was);
  const r = await run('redo', {});
  assert.equal(size(), 200);
  assert.match(r.message, /重做/);
  // a new change: the undone 240 can no longer come back
  await run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 180 } });
  await assert.rejects(run('redo', {}), /nothing to redo/);
  await run('undo', {});
  assert.equal(size(), 200);
  const h = await run('history', {});
  assert.equal(h[0].op, 'undo');
  const state = await run('undo_state', {});
  assert.ok(state.undo);
  assert.ok(state.redo);
});
