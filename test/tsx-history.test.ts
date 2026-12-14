// A composition written in TSX is in the project's history like any other (ops/history.ts): set_tsx_attr and
// write_tsx_nodes are commits, undo and redo take them back and put them back, and a change made since by someone else
// (another device) to another attribute stays when one is undone, as live sync merges trees. history_diff lists what
// changed element by element.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import * as history from '../ops/history.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const REPO = path.resolve(import.meta.dirname, '..');
const dir = tmpProject();
fs.mkdirSync(path.join(dir, 'compositions/shots'), { recursive: true });
fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/layers.tsx'));
fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/shots/two.tsx'));
fs.writeFileSync(path.join(dir, 'compositions/shots/two.graph.json'), '{"layers":{}}\n');
const ctx = createContext(dir);
after(() => ctx.renderer.close());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const file = path.join(dir, 'compositions/layers.tsx');
const attr = (id: string, name: string) => {
  const find = (els: any[]): any => els.map((e) => (e.id === id ? e : find(e.children))).find(Boolean);
  return find(parseTsx(fs.readFileSync(file, 'utf8')).root)?.attrs[name];
};

test('history keeps the TSX compositions, in folders too, and their graph.json', () => {
  const t = history.tracked(ctx.project);
  for (const f of ['compositions/layers.tsx', 'compositions/shots/two.tsx', 'compositions/shots/two.graph.json']) assert.ok(t.includes(f), f);
});

test('an attribute set is a commit: undo takes it back to the byte, redo puts it back', async () => {
  const before = fs.readFileSync(file, 'utf8');
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'bar', attr: 'radius', value: '{12}' });
  assert.equal(attr('bar', 'radius'), '{12}');
  await run('write_tsx_nodes', { path: 'compositions/layers.tsx', layer: 'badge', edit: { edit: 'value', node: 'spark', attr: 'points', value: '{6}' } });
  assert.equal(attr('spark', 'points'), '{6}');
  await run('undo', {});
  assert.equal(attr('spark', 'points'), '{5}');
  await run('undo', {});
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  await run('redo', {});
  assert.equal(attr('bar', 'radius'), '{12}');
});

test("undo leaves another device's later change to another attribute where it is", async () => {
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'plate', attr: 'radius', value: '{40}' });
  // another device changes the title's words; live sync writes it and records it as theirs
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  const title = tree.root[0]!.children.find((l) => l.id === 'title')!;
  title.children.find((c) => c.id === 'words')!.attrs.text = '"Changed elsewhere"';
  fs.writeFileSync(file, printTree(tree));
  history.record(ctx.project, { author: { kind: 'person' }, op: 'sync', message: 'from another device', synced: true });
  await run('undo', {});
  assert.equal(attr('plate', 'radius'), '{28}');
  assert.equal(attr('words', 'text'), '"Changed elsewhere"');
});

test('a diff between versions names the element and attribute that changed', async () => {
  const from = history.head(ctx.project)!.id;
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'dot', attr: 'fill', value: '"#ff0000"' });
  const d = history.diff(ctx.project, from);
  const f = d.files.find((x) => x.path === 'compositions/layers.tsx')!;
  assert.equal(f.status, 'changed');
  assert.deepEqual(
    f.changes.map((c) => c.path),
    ['/root/layers/children/dots/children/dot/attrs/fill'],
  );
});

test('edits of a JSON and a TSX composition in turn undo one by one, the last first', async () => {
  // the headline's font size, wherever the document keeps it (scenes and layers, or elements once migrated)
  const size = () => {
    const find = (v: any): any =>
      Array.isArray(v) ? v.map(find).find((x) => x !== undefined) : v && typeof v === 'object' ? (v.id === 'headline' ? v : find(Object.values(v))) : undefined;
    return find(JSON.parse(fs.readFileSync(path.join(dir, 'compositions/teaser.json'), 'utf8')))?.props?.fontSize;
  };
  const was = { size: size(), radius: attr('bar', 'radius') };
  await run('set_props', { composition: 'teaser', element: 'headline', props: { fontSize: 153 } });
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'bar', attr: 'radius', value: '{7}' });
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, { size: 153, radius: '{7}' });
  await run('undo', {});
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, { size: 153, radius: was.radius }, 'the TSX edit, the last, goes first');
  await run('undo', {});
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, was);
  await run('redo', {});
  await run('redo', {});
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, { size: 153, radius: '{7}' });
});
