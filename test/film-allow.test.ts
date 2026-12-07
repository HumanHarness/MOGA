// A composition that says it is no film (meta.allow.film: a storyboard, a contact sheet) leaves out the rules that judge
// a film's cuts, pacing and 1080p reading, and keeps every other check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FILM_ONLY, forComposition } from '../core/lint.ts';

const issues = [
  'continuity/handoff',
  'timeline/gap',
  'layout/safe-area',
  'text/too-small',
  'motion/dead-hold',
  'token/raw-color',
  'media/missing',
  'component/prop',
].map((rule) => ({ rule }));

test('a film keeps every issue', () => {
  assert.deepEqual(forComposition(issues, {}), issues);
});

test('a storyboard leaves out only the film rules, with the reason in the document', () => {
  const kept = forComposition(issues, { allow: { film: 'storyboard: six shots loop side by side' } }).map((x) => x.rule);
  assert.deepEqual(kept, ['token/raw-color', 'media/missing', 'component/prop']);
  assert.ok(FILM_ONLY('continuity/early-transition'));
  assert.ok(!FILM_ONLY('composition/missing'));
});

test('an empty reason opts out of nothing', () => {
  assert.equal(forComposition(issues, { allow: { film: '' } }).length, issues.length);
});
