// One element's history: the versions that changed it (a component layer's code too), and putting that element alone
// back to how it was in one of them while every other change since stays (ops/element-history.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inElement } from '../ops/element-history.ts';

test('a field path is inside an element, or one of its groups', () => {
  assert.ok(inElement('/elements/intro/elements/headline/props/y', 'headline'));
  assert.ok(inElement('/elements/intro/elements/headline/props/y', 'intro'));
  assert.ok(!inElement('/elements/intro/elements/headline/props/y', 'sub'));
  assert.ok(!inElement('/meta/title', 'headline'));
});
