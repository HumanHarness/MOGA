// Publishing from a library item's menu (studio/features/publish-pick.ts): which kinds offer it, a lone project
// component as its own package and anything else as a bundle of what is picked, what the dialog starts with, and why
// a bundle leaves something out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { descriptionOf, leftOutGroups, nameOf, publishWay, sharedTags, tabItem } from '../studio/features/publish-pick.ts';

const row = (kind: string, name = 'x', extra: Record<string, unknown> = {}) => ({ kind, name, title: name, detail: '', tags: [] as string[], ...extra });

test('a TSX definition is previewed without the old tag package actions', () => {
  for (const name of ['../components/demo.tsx', '@moga/test/demo.tsx']) {
    const row = { kind: 'component', name };
    assert.equal(publishWay([row]), null);
  }
});

test('every kind a bundle carries offers publishing; a lone component is its own package', () => {
  assert.equal(publishWay([row('component')]), 'component');
  for (const kind of ['composition', 'skill', 'rule', 'token', 'media']) assert.equal(publishWay([row(kind)]), 'items', kind);
  for (const kind of ['reference', 'example', 'codebase', 'document']) assert.equal(publishWay([row(kind)]), null, kind);
  // several picked: a bundle when any of them can go, even two components
  assert.equal(publishWay([row('component', 'a'), row('component', 'b')]), 'items');
  assert.equal(publishWay([row('composition'), row('media', 'media/a.png')]), 'items');
  assert.equal(publishWay([row('reference'), row('document')]), null);
  // MOGA's own skills and a style's rules are in every library: nothing to publish
  assert.equal(publishWay([row('skill', 'brief', { detail: '技能 · MOGA 自带 · How to write a brief' })]), null);
  assert.equal(publishWay([row('rule', 'r', { detail: '规则 · 风格 m3-expressive · text.size ≥ 24' })]), null);
  assert.equal(publishWay([row('skill', 'score-kit', { detail: '技能 · 这个工程的 · Use the tile' })]), 'items');
  // another project's row is imported, not published
  assert.equal(publishWay([row('component', 'a', { project: { id: 'p', name: 'P' } })]), null);
});

test('the dialog starts from what was picked: a name, the description, the tags they share', () => {
  assert.equal(descriptionOf(row('component', 'stat-tile', { detail: '素材 · 组件 · A number that counts up' })), 'A number that counts up');
  assert.equal(descriptionOf(row('skill', 's', { detail: '技能 · 这个工程的 · Use the tile' })), 'Use the tile');
  assert.equal(descriptionOf(row('rule', 'r', { detail: '规则 · 代码 · lint/r.ts · scores are big' })), 'scores are big');
  assert.equal(descriptionOf(row('media', 'media/a.png', { detail: '素材 · 图片' })), '');
  assert.equal(nameOf([row('media', 'media/luts/Warm Film.cube')]), 'warm-film');
  assert.equal(nameOf([row('media', '片头'), row('component', 'stat-tile')]), 'stat-tile');
  assert.equal(nameOf([row('media', '片头')]), '');
  assert.deepEqual(sharedTags([row('a', 'a', { tags: ['ui', 'card'] }), row('b', 'b', { tags: ['card'] })]), ['card', 'ui']);
});

test('what a bundle leaves out is grouped by why', () => {
  assert.deepEqual(
    leftOutGroups([
      { kind: 'composition', name: '片头', why: 'its name: a package names compositions in Latin letters' },
      { kind: 'skill', name: 'component', why: "MOGA's own skill: every project has it" },
      { kind: 'reference', name: 'title', why: 'a bundle carries …' },
      { kind: 'document', name: 'intro', why: 'a bundle carries …' },
      { kind: 'media', name: 'media/封面.png', why: 'its file name: a package names media in Latin letters' },
    ]),
    [
      { why: 'composition_name', items: ['片头'] },
      { why: 'builtin_skill', items: ['component'] },
      { why: 'kind', items: ['title', 'intro'] },
      { why: 'media_name', items: ['封面.png'] },
    ],
  );
});

test('a preview tab offers publishing what it shows, when a bundle can carry it', () => {
  assert.deepEqual(tabItem({ kind: 'media', name: 'media/a.png' }), { kind: 'media', name: 'media/a.png' });
  assert.deepEqual(tabItem({ kind: 'doc', name: 'skill:score-kit' }), { kind: 'skill', name: 'score-kit' });
  assert.deepEqual(tabItem({ kind: 'doc', name: 'rule:score-max' }), { kind: 'rule', name: 'score-max' });
  assert.equal(tabItem({ kind: 'doc', name: 'code:src/a.ts' }), null);
  assert.deepEqual(tabItem({ kind: 'tsx', name: 'compositions/main.tsx' }), { kind: 'composition', name: 'main' });
  // one element of it alone, or a component's file, is not an item of the library
  assert.equal(tabItem({ kind: 'tsx', name: 'compositions/main.tsx', only: 'title' }), null);
  assert.equal(tabItem({ kind: 'tsx', name: 'components/card.tsx' }), null);
});
