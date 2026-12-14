// A reply's mentions: what the agent cites (agent/ref-material.ts CITING) and how the Studio reads it into a chip that opens it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchCitation, changeOf, mentionOf } from '../studio/features/mention-refs.ts';
import { comparisonsOf } from '../studio/features/call-touches.ts';
import { citeMade } from '../agent/results.ts';

test('a mention names a version, a run of them, or a thing in the project', () => {
  assert.deepEqual(mentionOf({ kind: 'commit', id: 'c3' }), { kind: 'commit', first: 'c3', last: 'c3' });
  assert.deepEqual(mentionOf({ kind: 'commit', id: 'c1..c3' }), { kind: 'commit', first: 'c1', last: 'c3' });
  assert.deepEqual(mentionOf({ kind: 'element', composition: 'intro', id: 'title' }), { kind: 'element', composition: 'intro', id: 'title' });
  // as the person's own @ of an element reaches the agent: a layer, its composition before a slash
  assert.deepEqual(mentionOf({ kind: 'layer', id: 'intro/title' }), { kind: 'element', composition: 'intro', id: 'title' });
  assert.deepEqual(mentionOf({ kind: 'media', id: 'media/clip.mp4' }), { kind: 'media', id: 'media/clip.mp4' });
  assert.deepEqual(mentionOf({ kind: 'chat', id: 'ch1' }), { kind: 'chat', id: 'ch1' });
  // what the Studio cannot open stays words
  assert.equal(mentionOf({ kind: 'element', id: 'title' }), null);
  assert.equal(mentionOf({ kind: 'spaceship', id: 'x' }), null);
  assert.equal(mentionOf({ kind: 'commit' }), null);
  assert.equal(mentionOf(undefined), null);
});

test('a cited version opens from the one before it to it; a run from before its first to its last', () => {
  // newest first, as the history lists them
  const versions = [
    { id: 'c3', parent: 'c2' },
    { id: 'c2', parent: 'c1' },
    { id: 'c1', parent: 'c0' },
    { id: 'c0', parent: null },
  ];
  assert.deepEqual(changeOf({ kind: 'commit', first: 'c2', last: 'c2' }, versions), { from: 'c1', to: 'c2' });
  assert.deepEqual(changeOf({ kind: 'commit', first: 'c1', last: 'c3' }, versions), { from: 'c0', to: 'c3' });
  assert.deepEqual(changeOf({ kind: 'commit', first: 'c3', last: 'c1' }, versions), { from: 'c0', to: 'c3' });
  // the first version has nothing to compare with, and one the history does not hold cannot open
  assert.equal(changeOf({ kind: 'commit', first: 'c0', last: 'c0' }, versions), null);
  assert.equal(changeOf({ kind: 'commit', first: 'zz', last: 'zz' }, versions), null);
});

test('only branch heads already linked by this reply’s successful pinned comparison lose a duplicate commit chip', () => {
  const versions = [{ id: 'base', parent: 'start' }];
  const head = 'a'.repeat(64);
  const compare = [
    { composition: 'main', branch: 'A', version: head },
    { composition: 'main', branch: 'B', version: 'base' },
    { composition: 'main', version: 'older' },
  ];
  const call = { name: 'show_in_studio', input: { compare }, ok: true };
  const saved = comparisonsOf([call]);
  assert.equal(branchCitation(head, saved, versions), true);
  for (const id of ['base', 'older', 'other', head.slice(0, 8), 'base..' + head, head + '..' + head]) {
    assert.equal(branchCitation(id, saved, versions), false);
  }
  assert.equal(branchCitation(head, [], versions), false);
  assert.equal(branchCitation(head, comparisonsOf([{ ...call, ok: false }]), versions), false);
  assert.equal(branchCitation(head, comparisonsOf([{ ...call, input: { compare: [compare[0], { composition: 'main', branch: 'D' }] } }]), versions), false);
});

test('a reply said with an edit cites the version that edit made', () => {
  const said = '标题放大了 <mention kind="commit" id="this"/>';
  assert.equal(citeMade(said, '{"ok":true,"commit":"c9","composition":"intro"}'), '标题放大了 <mention kind="commit" id="c9"/>');
  assert.equal(citeMade(said, '{"ok":true,"commit":"c9","commits":["c7","c8","c9"]}'), '标题放大了 <mention kind="commit" id="c7..c9"/>');
  // a batch answers step by step
  assert.equal(citeMade(said, '1/2 edit_elements: {"ok":true,"commit":"c4"}\n2/2 lint: {"errors":0}'), '标题放大了 <mention kind="commit" id="c4"/>');
  // an edit that made nothing (or failed) cites nothing
  assert.equal(citeMade(said, ''), '标题放大了');
  assert.equal(citeMade('no mention here', '{"commit":"c1"}'), 'no mention here');
});
