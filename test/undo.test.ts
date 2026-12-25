// Undo and redo: the last change, whoever made it (a person in the Studio or an agent), goes back, and comes back again.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { attrIn, editFilm, readFilm, retitled, titleIn } from './film.ts';
import { filmProject, jsonProject } from './helpers.ts';
import * as history from '../ops/history.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(filmProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const size = () => attrIn(ctx.project.dir, 'logo', 'size');

test('undo takes back the last change, redo puts it back, a new change clears what could be redone', async () => {
  const was = size();
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 200 } });
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 240 } });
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
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 180 } });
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
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 150 } });
  await run('undo', {});
  assert.equal((await run('undo_state', {})).redo.op, 'set_props');
  // the composition saved again in an editor
  editFilm(ctx.project.dir, retitled('saved by hand'));
  const state = await run('undo_state', {});
  assert.equal(state.redo, null);
  assert.equal(state.undo.op, 'outside');
  await assert.rejects(run('redo', {}), /nothing to redo/);
  assert.equal((await run('undo', {})).message, '撤回：在 MOGA 之外改的');
  assert.notEqual(titleIn(readFilm(ctx.project.dir)), 'saved by hand');
});

test("with live sync, undo takes back only this copy's change: another device's later change to the same file stays", async () => {
  const c = createContext(filmProject());
  const go = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);
  const at = () => attrIn(c.project.dir, 'logo', 'size');
  const was = at();
  await go('set_props', { composition: 'teaser', layer: 'logo', props: { size: 210 } });
  // another device's change arrives (as live sync writes it): the title, in the same file
  editFilm(c.project.dir, retitled('from the iMac'));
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
  assert.equal(titleIn(readFilm(c.project.dir)), 'from the iMac', "the other device's change is kept");
  // and the other device's change is never undone here
  await assert.rejects(go('undo'), /nothing to undo/);
  c.renderer.close();
});

test('undo skips a superseded edit even when the remote value matches an older local edit', async (t) => {
  const c = createContext(filmProject());
  t.after(() => c.renderer.close());
  const go = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);
  const setSize = (size: number) => go('set_props', { composition: 'teaser', element: 'logo', props: { size } });
  await setSize(180);
  await setSize(210);
  const remote = editFilm(c.project.dir, (text) => text.replace('size={210}', 'size={180}'));
  const latest = history.record(c.project, { author: { kind: 'person' }, op: 'sync', message: 'other device', synced: true })!;
  assert.deepEqual(await go('undo_state'), { undo: null, redo: null });
  assert.deepEqual(history.stacks(c.project), { done: [], undone: [] });
  await assert.rejects(go('undo'), /nothing to undo/);
  assert.equal(readFilm(c.project.dir), remote);
  assert.equal(history.head(c.project)?.id, latest.id);
});

test("undo and redo skip superseded steps and move only what each actually changed, including a local agent's edit", async (t) => {
  const c = createContext(filmProject());
  t.after(() => c.renderer.close());
  const p = c.project;
  const file = path.join(p.dir, 'locales/undo.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const save = (x: number, y: number, z: number) => fs.writeFileSync(file, JSON.stringify({ x, y, z }));
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const person = { kind: 'person' as const };
  const peer = { author: person, op: 'sync', message: 'peer', device: { id: 'other', name: 'other' } };
  save(0, 0, 0);
  history.checkpoint(p);
  save(1, 1, 1);
  const edit = history.record(p, { author: { kind: 'agent' }, op: 'files', message: 'edit' })!;
  save(2, 1, 1);
  history.record(p, { author: person, op: 'outside', message: 'newer' });
  save(3, 1, 1);
  history.record(p, { ...peer, synced: true });
  assert.equal(history.undoState(p).undo?.author, 'agent');
  assert.equal(history.undo(p, person).undoes, edit.id);
  assert.deepEqual(read(), { x: 3, y: 0, z: 0 });
  // A history brought from another device can contain its own local commits, without a synced flag.
  save(0, 4, 0);
  history.record(p, peer);
  assert.equal(history.redo(p, person).redoes, edit.id);
  assert.deepEqual(read(), { x: 0, y: 4, z: 1 });
  save(1, 1, 1);
  history.record(p, { ...peer, synced: true });
  assert.equal(history.undo(p, person).undoes, edit.id);
  assert.deepEqual(read(), { x: 1, y: 1, z: 0 });
  save(1, 1, 5);
  const last = history.record(p, { ...peer, synced: true });
  assert.deepEqual(history.undoState(p), { undo: null, redo: null });
  assert.throws(() => history.redo(p, person), /nothing to redo/);
  assert.equal(history.head(p)?.id, last?.id);
});

test('a file changed, removed or recreated elsewhere survives undo of an earlier local change', async (t) => {
  const c = createContext(filmProject());
  t.after(() => c.renderer.close());
  const p = c.project;
  const files = ['made', 'removed', 'recreated', 'invalid'].map((s) => path.join(p.dir, 'assets', s + '.json'));
  const [made, removed, recreated, invalid] = files;
  const text = path.join(p.dir, 'TASTE.md');
  const person = { kind: 'person' as const };
  fs.mkdirSync(path.dirname(made), { recursive: true });
  for (const f of [removed, recreated, invalid]) fs.writeFileSync(f, '{}');
  history.checkpoint(p);
  for (const f of [made, removed, invalid]) fs.writeFileSync(f, '{"here":true}');
  fs.rmSync(recreated);
  fs.writeFileSync(text, 'here');
  history.record(p, { author: person, op: 'files', message: 'edit' });
  for (const f of [made, recreated]) fs.writeFileSync(f, '{"peer":true}');
  fs.rmSync(removed);
  fs.writeFileSync(invalid, '{');
  fs.writeFileSync(text, 'peer');
  history.record(p, { author: person, op: 'sync', message: 'peer', synced: true });
  assert.throws(() => history.undo(p, person), /nothing to undo/);
  assert.equal(fs.existsSync(removed), false);
  for (const f of [made, recreated]) assert.equal(fs.readFileSync(f, 'utf8'), '{"peer":true}');
  assert.equal(fs.readFileSync(invalid, 'utf8'), '{');
  assert.equal(fs.readFileSync(text, 'utf8'), 'peer');
});

test('undo prepares every file before replacing any, including when a directory is no longer available', async (t) => {
  const c = createContext(filmProject());
  t.after(() => c.renderer.close());
  const p = c.project;
  const first = path.join(p.dir, 'TASTE.md');
  const dir = path.join(p.dir, 'compositions', 'nested');
  const last = path.join(dir, 'film.tsx');
  fs.mkdirSync(dir);
  fs.writeFileSync(last, 'export default <Composition id="film" />;');
  history.checkpoint(p);
  fs.writeFileSync(first, 'edited');
  fs.rmSync(last);
  fs.rmdirSync(dir);
  const person = { kind: 'person' as const };
  const edit = history.record(p, { author: person, op: 'files', message: 'edit' });
  fs.writeFileSync(dir, 'occupied');
  assert.throws(() => history.undo(p, person));
  assert.equal(fs.readFileSync(first, 'utf8'), 'edited');
  assert.equal(fs.readFileSync(dir, 'utf8'), 'occupied');
  assert.equal(history.head(p)?.id, edit?.id);
});

test('a remote property change survives undo and redo of a local reorder', (t) => {
  const c = createContext(filmProject());
  t.after(() => c.renderer.close());
  const p = c.project;
  const file = path.join(p.dir, 'assets/order.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const a = { id: 'a', value: 1 };
  const b = { id: 'b' };
  const peer = { ...a, value: 2 };
  const person = { kind: 'person' as const };
  const save = (items: { id: string }[]) => fs.writeFileSync(file, JSON.stringify({ items }));
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8')).items;
  save([a, b]);
  history.checkpoint(p);
  save([b, a]);
  history.record(p, { author: person, op: 'files', message: 'reorder' });
  save([b, peer]);
  history.record(p, { author: person, op: 'sync', message: 'peer', synced: true });
  history.undo(p, person);
  assert.deepEqual(read(), [peer, b]);
  history.redo(p, person);
  assert.deepEqual(read(), [b, peer]);
});

test("undo stops at MOGA's own migration: the project is never taken back to JSON", async () => {
  const c = createContext(jsonProject());
  after(() => c.renderer.close());
  const go = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);
  await go('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 210 } });
  await go('separate_compositions');
  await go('convert_project');
  const tsx = () => fs.readdirSync(path.join(c.project.dir, 'compositions')).filter((f) => f.endsWith('.tsx'));
  const converted = tsx();
  assert.ok(converted.length);
  // the change before it was made to the JSON, which is gone: nothing is left to undo, however fast undo is pressed
  for (let k = 0; k < 3; k++) await assert.rejects(go('undo'), /nothing to undo/);
  assert.deepEqual(tsx(), converted);
  assert.equal((await go('undo_state')).undo, null);
});
