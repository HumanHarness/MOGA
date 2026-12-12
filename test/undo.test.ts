// Undo and redo: the last change, whoever made it (a person in the Studio or an agent), goes back, and comes back again.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MG } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import * as history from '../ops/history.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const size = () => MG.findElement(ctx.project.get('compositions', 'teaser'), 'logo')!.el.props?.fontSize;

test('undo takes back the last change, redo puts it back, a new change clears what could be redone', async () => {
  const was = size();
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 200 } });
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 240 } });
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
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 180 } });
  await assert.rejects(run('redo', {}), /nothing to redo/);
  await run('undo', {});
  assert.equal(size(), 200);
  const h = await run('history', {});
  assert.equal(h[0].op, 'undo');
  const state = await run('undo_state', {});
  assert.ok(state.undo);
  assert.ok(state.redo);
});

test('after a change outside MOGA, undo_state says what undo and redo will do: take back that change, and nothing to redo', async () => {
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 150 } });
  await run('undo', {});
  assert.equal((await run('undo_state', {})).redo.op, 'set_props');
  // the composition saved again in an editor
  const f = path.join(ctx.project.dir, 'compositions/teaser.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.title = 'saved by hand';
  fs.writeFileSync(f, JSON.stringify(doc, null, 2) + '\n');
  const state = await run('undo_state', {});
  assert.equal(state.redo, null);
  assert.equal(state.undo.op, 'outside');
  await assert.rejects(run('redo', {}), /nothing to redo/);
  assert.equal((await run('undo', {})).message, '撤回：在 MOGA 之外改的');
  assert.notEqual(JSON.parse(fs.readFileSync(f, 'utf8')).meta.title, 'saved by hand');
});

test("with live sync, undo takes back only this copy's change: another device's later change to the same file stays", async () => {
  const c = createContext(tmpProject());
  const go = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);
  const at = () => MG.findElement(c.project.get('compositions', 'teaser'), 'logo')!.el.props?.fontSize;
  const was = at();
  await go('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 210 } });
  // another device's change arrives (as live sync writes it): the title, in the same file
  const f = path.join(c.project.dir, 'compositions/teaser.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.title = 'from the iMac';
  fs.writeFileSync(f, JSON.stringify(doc, null, 2) + '\n');
  history.record(c.project, {
    author: { kind: 'person', surface: 'studio' },
    op: 'set_meta',
    message: '改了标题',
    synced: true,
    device: { id: 'imac', name: 'iMac' },
  });
  assert.equal((await go('undo_state')).undo.op, 'set_props', "what undo would take back is this copy's change");
  await go('undo');
  assert.equal(at(), was);
  assert.equal(c.project.get('compositions', 'teaser').meta?.title, 'from the iMac', "the other device's change is kept");
  // and the other device's change is never undone here
  await assert.rejects(go('undo'), /nothing to undo/);
  c.renderer.close();
});
