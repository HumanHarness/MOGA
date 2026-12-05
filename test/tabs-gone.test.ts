// A deleted composition, asset or reference video closes the preview tabs that show it, and the right tab comes to
// the front (studio/features/tabs-gone.ts; the Studio's closeTabsWhere and drop-gone.ts act on it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frontAfter, missing, shows, showsAny } from '../studio/features/tabs-gone.ts';

test('a deleted composition takes its own tab and the tabs of its elements, nothing else', () => {
  const g = { kind: 'composition', name: 'teaser' } as const;
  assert.equal(shows({ kind: 'composition', name: 'teaser' }, g), true);
  assert.equal(shows({ kind: 'doc', name: 'layer:teaser#s1#headline' }, g), true);
  assert.equal(shows({ kind: 'composition', name: 'teaser-slash' }, g), false);
  assert.equal(shows({ kind: 'doc', name: 'layer:teaser-slash#s1#headline' }, g), false);
  assert.equal(shows({ kind: 'asset', name: 'teaser' }, g), false);
  assert.equal(shows({ kind: 'doc', name: 'skill:teaser' }, g), false);
});

test('a deleted asset or reference takes only its own tab', () => {
  assert.equal(shows({ kind: 'asset', name: 'ctaButton' }, { kind: 'asset', name: 'ctaButton' }), true);
  assert.equal(shows({ kind: 'composition', name: 'ctaButton' }, { kind: 'asset', name: 'ctaButton' }), false);
  assert.equal(shows({ kind: 'reference', name: 'media/ref.mov' }, { kind: 'reference', name: 'media/ref.mov' }), true);
  assert.equal(shows({ kind: 'media', name: 'media/ref.mov' }, { kind: 'reference', name: 'media/ref.mov' }), false);
  assert.equal(
    showsAny({ kind: 'asset', name: 'b' }, [
      { kind: 'composition', name: 'a' },
      { kind: 'asset', name: 'b' },
    ]),
    true,
  );
});

test('what an agent deleted is found among the open tabs and pins, once each', () => {
  const open = [
    { kind: 'composition', name: 'teaser' },
    { kind: 'doc', name: 'layer:gone#s1#title' },
    { kind: 'composition', name: 'gone' },
    { kind: 'asset', name: 'ctaButton' },
    { kind: 'asset', name: 'old' },
    { kind: 'reference', name: 'media/ref.mov' },
    { kind: 'doc', name: 'rule:pace' },
    { kind: 'compare', name: 'abc..now' },
  ] as const;
  assert.deepEqual(missing([...open], { compositions: [{ name: 'teaser' }], assets: ['ctaButton'] }), [
    { kind: 'composition', name: 'gone' },
    { kind: 'asset', name: 'old' },
  ]);
  assert.deepEqual(missing([...open], { compositions: [{ name: 'teaser' }, { name: 'gone' }], assets: ['ctaButton', 'old'] }), []);
});

test('the tab in front stays in front, else the next one left after it, else the last one', () => {
  const keep = (gone: number[]) => (j: number) => !gone.includes(j);
  // tabs 0..4, tab 3 in front
  assert.equal(frontAfter(5, 3, keep([1])), 2); // a tab before it closes: it moves up one
  assert.equal(frontAfter(5, 3, keep([4])), 3); // one after it closes: it stays where it is
  assert.equal(frontAfter(5, 3, keep([3])), 3); // it closes: the one after it (old 4) comes to the front
  assert.equal(frontAfter(5, 3, keep([3, 4])), 2); // it and all after it close: the last one left
  assert.equal(frontAfter(5, 0, keep([0, 2])), 0); // the first closes: old 1 comes to the front
  assert.equal(frontAfter(5, 3, keep([0, 1, 2, 3, 4])), -1); // none left
});
