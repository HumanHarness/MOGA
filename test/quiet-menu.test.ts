// Which right clicks keep the browser's own menu (runtime/quiet-menu.ts): a field, a link and selected text do; the
// rest of a MOGA page (the Studio's empty places, the stage) does not. test/web-boot.test.ts checks it in Chromium.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepsBrowserMenu } from '../runtime/quiet-menu.ts';

/** An element that matches `inside` selectors (it, or an ancestor, is one of them). */
const el = (inside: string[] = [], isContentEditable = false) => ({
  isContentEditable,
  closest: (selector: string) => (selector.split(',').some((s) => inside.includes(s.trim())) ? {} : null),
});
const box = { left: 10, right: 110, top: 20, bottom: 40 };
const selected = {
  isCollapsed: false,
  rangeCount: 1,
  getRangeAt: () => ({ getClientRects: () => [box] }),
};
const caret = {
  isCollapsed: true,
  rangeCount: 1,
  getRangeAt: () => ({ getClientRects: () => [] }),
};

test('an empty place loses the browser menu', () => {
  assert.equal(keepsBrowserMenu(el(), 50, 30, null), false);
  assert.equal(keepsBrowserMenu(el(), 50, 30, caret), false);
});

test('fields keep it: input, textarea, select and editable text', () => {
  for (const f of ['input', 'textarea', 'select']) assert.equal(keepsBrowserMenu(el([f]), 0, 0, null), true, f);
  assert.equal(keepsBrowserMenu(el([], true), 0, 0, null), true, 'contenteditable');
  assert.equal(keepsBrowserMenu(el(['[contenteditable]:not([contenteditable="false"])']), 0, 0, null), true, 'inside one');
});

test('a link keeps it', () => {
  assert.equal(keepsBrowserMenu(el(['a[href]']), 0, 0, null), true);
});

test('selected text keeps it only where the right click falls on the selection', () => {
  assert.equal(keepsBrowserMenu(el(), 50, 30, selected), true, 'on it');
  assert.equal(keepsBrowserMenu(el(), 300, 30, selected), false, 'elsewhere, text selected in another place');
});

test('something that is not an element (a document, nothing) loses it', () => {
  assert.equal(keepsBrowserMenu(null, 0, 0, null), false);
  assert.equal(keepsBrowserMenu({}, 0, 0, null), false);
});
