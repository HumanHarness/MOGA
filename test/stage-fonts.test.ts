import assert from 'node:assert/strict';
import test from 'node:test';
import { stageStyles, sourceChars, coversSource } from '../runtime/stage-fonts.ts';

test('the built stage supplies the same stylesheet to preview and export', () => {
  const page = new URL('https://example.test/p/home/runtime/stage.html');
  const html = '<link rel="modulepreload" href="/script.js"><link rel="stylesheet" crossorigin href="/assets/stage-Bpqqz2WR.css">';
  assert.deepEqual(stageStyles(html, page), ['https://example.test/assets/stage-Bpqqz2WR.css']);
  assert.deepEqual(stageStyles('<link rel="stylesheet" href="./local.css"><link href="/font.css" rel="stylesheet">', page), [
    new URL('./local.css', page).href,
    'https://example.test/font.css',
  ]);
});

test('a later source can request additional font subsets, including from package dependencies', () => {
  const files = { 'button.tsx': 'Get started' };
  const latin = sourceChars(files);
  assert.ok(coversSource([], latin));
  assert.ok(coversSource([[0, 255]], latin));
  assert.ok(!coversSource([[0x4e00, 0x9fff]], latin));
  const next = sourceChars({ ...files, 'icon.tsx': '新😀' });
  assert.ok(coversSource([[0x4e00, 0x9fff]], next));
  assert.ok(coversSource([[0x1f600, 0x1f600]], next));
});

test('button documentation does not download emoji, but visible arrows and emoji still do', () => {
  const emoji: [number, number][] = [
    [0x2194, 0x2199],
    [0x1f600, 0x1f600],
  ];
  const button = '\uFEFF// sizes\r\n  // round ↔ square\r\n\nexport default <Text text="Get started" />';
  assert.equal(coversSource(emoji, sourceChars({ 'button.tsx': button })), false);
  for (const text of ['↔', '😀']) {
    const source = 'export const label = `first line\n// ' + text + '`';
    assert.ok(coversSource(emoji, sourceChars({ 'button.tsx': button, 'label.tsx': source })));
  }
});
