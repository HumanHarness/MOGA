// A composition in TSX read and written by its layers' nodes (ops/tsx-nodes.ts, docs/decisions/nodes.md TB7): the list of
// TSX compositions, a read as the tree, one edit a write printed back to the file, and a refused edit or a path outside
// compositions/ leaving the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readTsx, tsxCompositions, writeTsxNodes } from '../ops/tsx-nodes.ts';

const REPO = path.resolve(import.meta.dirname, '..');

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tsx-nodes-'));
  fs.mkdirSync(path.join(dir, 'compositions/shots'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/layers.tsx'));
  fs.writeFileSync(path.join(dir, 'compositions/shots/old.json'), '{}');
  return dir;
}

test('the TSX compositions are listed by their path, and only those', () => {
  const dir = project();
  fs.copyFileSync(path.join(dir, 'compositions/layers.tsx'), path.join(dir, 'compositions/shots/two.tsx'));
  assert.deepEqual(tsxCompositions(dir), ['compositions/layers.tsx', 'compositions/shots/two.tsx']);
  assert.deepEqual(tsxCompositions(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-empty-'))), []);
});

test('a value written is printed to the file, and read back the same', () => {
  const dir = project();
  const w = writeTsxNodes(dir, 'compositions/layers.tsx', 'badge', { edit: 'value', node: 'bar', attr: 'radius', value: '{12}' });
  const file = fs.readFileSync(path.join(dir, 'compositions/layers.tsx'), 'utf8');
  assert.equal(file, w.text);
  assert.match(file, /<Rect id="bar"[^>]*radius=\{12\}/);
  const r = readTsx(dir, 'compositions/layers.tsx');
  assert.deepEqual(r.tree, w.tree);
});

test('a refused edit, a missing layer and a path outside compositions leave the file as it was', () => {
  const dir = project();
  const file = path.join(dir, 'compositions/layers.tsx');
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => writeTsxNodes(dir, 'compositions/layers.tsx', 'badge', { edit: 'value', node: 'donut', attr: 'in', value: '{[]}' }), /wire/);
  assert.throws(() => writeTsxNodes(dir, 'compositions/layers.tsx', 'nope', { edit: 'delete', nodes: ['bar'] }), /no <Layer>/);
  assert.throws(() => readTsx(dir, '../etc/passwd.tsx'), /not a composition/);
  assert.throws(() => readTsx(dir, 'compositions/missing.tsx'), /there is no/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
