import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';
import { compilePanel } from '../ops/registry/tool-panels.ts';
import { projectPoint, preview, type Gesture, type ToolPanel, type PadTarget } from '../core/tool-panel.ts';
import { tmpProject, REPO } from './helpers.ts';

const toolSource = 'function panel(){ const title:string = "Orbit"; return <GesturePad title={title} version={1} mapping="position"/> }';
const pick = { path: 'compositions/layers.tsx', element: 'badge' };
const points = [
  { x: 0.25, y: 0.25, ms: 0 },
  { x: 0.5, y: 0.75, ms: 1000 },
  { x: 0.75, y: 0.5, ms: 2000 },
];

function fixture() {
  const dir = tmpProject();
  const file = path.join(dir, pick.path);
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), file);
  const ctx = createContext(dir);
  const run = <T = unknown>(name: string, i: object = {}) => registry.run(name, i, ctx) as Promise<T>;
  const read = () => fs.readFileSync(file, 'utf8');
  return {
    dir,
    run,
    read,
    put: () => run<ToolPanel>('put_tool_panel', { toolSource }),
    snapshot: () => run<Omit<Gesture, 'points'> & PadTarget>('tool_gesture_target', pick),
  };
}

test('one native gesture creates editable TSX, survives tool removal, and undoes together', async () => {
  const { dir, run, read, put, snapshot } = fixture();
  const initial = read();
  const panel = await put();
  const at = await snapshot();
  const { axes: _axes, ...pin } = at;
  assert.deepEqual(preview(at, points[1]!), { x: 640, y: 540 });
  await run('apply_tool_gesture', { ...pin, points });
  assert.equal((await run<{ undo: { op: string } }>('undo_state')).undo.op, 'apply_tool_gesture');
  assert.notEqual(read(), initial);
  await run('remove_tool_panel', { revision: panel.revision });
  assert.equal(await run('tool_panel'), null);
  assert.ok((await compileTsx(dir, pick.path)).composition);
  const props = await tsxProps(dir, pick.path, pick.element, 1);
  assert(Array.isArray(props));
  for (const [name, v] of Object.entries({ x: 640, y: 540 })) assert.equal(props.find((p) => p.name === name)?.value, v);
  await run('undo');
  assert.equal(read(), initial);
});

test('a tool cannot call Studio or Node, and a bad replacement keeps the last description', async () => {
  const { run, put } = fixture();
  const good = await put();
  for (const bad of [
    'while(true){}',
    'return fetch("/")',
    'return process.cwd()',
    'return <GesturePad title="T" version={1} mapping="position" action="openProject"/>',
    'return <GesturePad title="T" version={1} mapping="unknown"/>',
  ]) {
    await assert.rejects(run('put_tool_panel', { toolSource: 'function panel(){' + bad + '}' }));
    assert.deepEqual(await run('tool_panel'), good);
  }
  assert.equal((await compilePanel(toolSource.replace('position', 'turn'))).mapping, 'turn');
});

test('a changed pick, replaced tool, stale revision, another project or malformed sample cannot overwrite an edit', async () => {
  const a = fixture(),
    b = fixture();
  const first = await a.put();
  await b.put();
  const { axes: _axes, ...pin } = await a.snapshot();
  const apply = { ...pin, points };
  const before = a.read();
  await assert.rejects(b.run('apply_tool_gesture', apply), /panel changed/);
  await assert.rejects(a.run('apply_tool_gesture', { ...apply, element: 'title' }), /target changed/);
  await assert.rejects(a.run('apply_tool_gesture', { ...apply, points: points.toReversed() }));
  await assert.rejects(a.run('apply_tool_gesture', { ...apply, points: [points[0], { ms: 30, x: 2, y: 1 }] }));
  fs.writeFileSync(path.join(a.dir, 'compositions/copy.tsx'), before);
  await assert.rejects(a.run('apply_tool_gesture', { ...apply, path: 'compositions/copy.tsx' }), /target changed/);
  await a.put();
  await assert.rejects(a.run('apply_tool_gesture', apply), /panel changed/);
  await assert.rejects(a.run('remove_tool_panel', { revision: first.revision }), /panel changed/);
  assert.equal(a.read(), before);
  const { axes: _, ...next } = await a.snapshot();
  await a.run('set_tsx_attr', { ...pick, attr: 'y', value: '{777}' });
  const changed = a.read();
  await assert.rejects(a.run('apply_tool_gesture', { ...next, points }), /target changed/);
  assert.equal(a.read(), changed);
});

test('a direction lock preserves the ray and clips at the pad edge', () => {
  const lock = { ms: 0, x: 0.75, y: 0.5 };
  assert.deepEqual(projectPoint({ ms: 5, x: 0.5, y: 0 }, lock), { ms: 5, x: 1, y: 0.5 });
  assert.deepEqual(projectPoint({ ms: 6, x: 0.25, y: 0.5 }, lock), { ms: 6, x: 0.75, y: 0.5 });
});

test('rotation and scale compile together, with no tool needed for playback', async () => {
  const { dir, run, read, snapshot } = fixture();
  const old = read();
  const { revision } = await run<ToolPanel>('put_tool_panel', { toolSource: toolSource.replace('position', 'turn') });
  const { axes: _axes, ...pin } = await snapshot();
  await run('apply_tool_gesture', { ...pin, points });
  await run('remove_tool_panel', { revision });
  await assert.rejects(run('apply_tool_gesture', { ...pin, points }), /panel changed/);
  const props = await tsxProps(dir, pick.path, pick.element, 1);
  assert(Array.isArray(props));
  for (const [name, v] of Object.entries({ rotate: 0, scale: 0.6875 })) assert.equal(props.find((p) => p.name === name)?.value, v);
  await run('undo');
  assert.equal(read(), old);
});

test('reject a project-supplied capability even when the panel was valid before', async () => {
  const { dir, run, read, put, snapshot } = fixture();
  await put();
  const initial = read();
  const { axes: _axes, ...pin } = await snapshot();
  const file = path.join(dir, 'tool-panel.json');
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  spec.control.command = 'run';
  fs.writeFileSync(file, JSON.stringify(spec));
  await assert.rejects(run('tool_panel'), /GesturePad/);
  await assert.rejects(run('apply_tool_gesture', { ...pin, points }));
  assert.equal(read(), initial);
});
