import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tsxTabTitle } from '../studio/features/tsx-tab-title.ts';

test('a TSX tab uses the title of its own composition, including after a rename', () => {
  const project = [
    { name: 'main', title: '主合成' },
    { name: 'shots/main', title: '片头' },
  ];
  assert.equal(tsxTabTitle('compositions/main.tsx', project), '主合成');
  assert.equal(tsxTabTitle('compositions/shots/main.tsx', project), '片头');
  assert.equal(tsxTabTitle('components/main.tsx', project), 'main');
  const renamed = [{ name: 'intro', title: '主合成' }];
  assert.equal(tsxTabTitle('compositions/main.tsx', renamed), 'main');
  assert.equal(tsxTabTitle('compositions/intro.tsx', renamed), '主合成');
});

test('a TSX tab keeps the file name until a title is available', () => {
  const path = 'compositions/shots/intro.tsx';
  assert.equal(tsxTabTitle(path), 'intro');
  assert.equal(tsxTabTitle(path, [{ name: 'shots/intro' }]), 'intro');
  assert.equal(tsxTabTitle(path, [{ name: 'shots/intro', title: '  ' }]), 'intro');
});
