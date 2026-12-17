// What the History list shows: a version that only changed code is left out unless asked, and a row names the
// compositions its version changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabComposition, tsxAt, compositionsOf, otherFiles, quiet, shown, type Listed } from '../studio/features/history-list.ts';

const v = (op: string, paths: string[], more: Partial<Listed> = {}): Listed & { id: string } => ({
  id: `${op}:${paths.join(',')}`,
  op,
  changes: paths.map((path) => ({ path })),
  ...more,
});

test('importing a package, or a component changed outside MOGA, has nothing to compare', () => {
  assert.equal(quiet(v('import_package', ['components/fb-card/component.ts', 'components/fb-card/icons.ts', 'moga.json'])), true);
  assert.equal(quiet(v('outside', ['components/fb-card/component.ts'])), true);
  assert.equal(quiet(v('outside', ['moga.json'])), true);
  // nothing changed at all
  assert.equal(quiet(v('outside', [])), true);
});

test('a version that changed what a video is made of is listed', () => {
  assert.equal(quiet(v('outside', ['compositions/teaser.json', 'components/fb-card/component.ts'])), false);
  assert.equal(quiet(v('put_asset', ['assets/logo.json'])), false);
  assert.equal(quiet(v('put_strings', ['locales/en.json'])), false);
  assert.equal(quiet(v('accept_rule', ['TASTE.md'])), false);
  // a snapshot and the start are always listed
  assert.equal(quiet(v('snapshot', [], { snapshot: 'v1' })), false);
  assert.equal(quiet(v('start', ['moga.json'])), false);
});

test('the compositions a version changed, once each, in order', () => {
  const c = v('outside', ['compositions/el-ch1.json', 'moga.json', 'compositions/el-ch2.json', 'compositions/el-ch1.json', 'assets/logo.json']);
  assert.deepEqual(compositionsOf(c), ['el-ch1', 'el-ch2']);
  assert.deepEqual(otherFiles(c), ['moga', 'logo']);
  assert.deepEqual(compositionsOf(v('import_package', ['components/x/component.ts'])), []);
});

test('the list leaves out code-only versions, counts them, and keeps one still waiting', () => {
  const edit = v('set_props', ['compositions/teaser.json']);
  const imp = v('import_package', ['components/x/component.ts']);
  const waiting = v('import_package', ['components/y/component.ts']);
  const all = [edit, imp, waiting];
  assert.deepEqual(shown(all), { list: [edit], hidden: 2 });
  assert.deepEqual(shown(all, { keep: (c) => c === waiting }), {
    list: [edit, waiting],
    hidden: 1,
  });
  assert.deepEqual(shown(all, { all: true }), { list: all, hidden: 0 });
});

test('TSX versions are listed by composition, including in folders, and the graph is not a composition', () => {
  const name = 'shots/first';
  const path = 'compositions/shots/first.tsx';
  const edit = v('set_tsx_attr', [path, 'compositions/shots/first.graph.json', 'compositions/second.json']);
  assert.deepEqual(compositionsOf(edit), [name, 'second']);
  assert.deepEqual(otherFiles(edit), ['first.graph']);
  assert.equal(tabComposition({ kind: 'tsx', name: path }), name);
  assert.equal(tabComposition({ kind: 'composition', name }), name);
  assert.equal(tabComposition({ kind: 'asset', name }), undefined);
  const list = [
    { id: 'gone', changes: [{ path, before: 'hash', after: null }] },
    { id: 'other', changes: [] },
    { id: 'converted', changes: [{ path, before: null, after: 'hash' }] },
    { id: 'start', changes: [] },
  ];
  assert.equal(tsxAt(name, 'now', false, list), false);
  assert.equal(tsxAt(name, 'other', false, list), true);
  assert.equal(tsxAt(name, 'converted', false, list), true);
  assert.equal(tsxAt(name, 'start', false, list), false);
});
