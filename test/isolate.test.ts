// A render of one element alone, or with no ground (core/isolate.ts): the stage doc changed before it is pinned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, withoutGround } from '../core/isolate.ts';
import type { Doc } from '../core/types.ts';

const doc: Doc = {
  version: 2,
  meta: { width: 1920, height: 1080, fps: 30, background: '{md.sys.color.surface}' },
  sequence: true,
  elements: [
    { id: 'intro', dur: 2, type: 'text', props: { text: 'Hi' } },
    {
      id: 'shot',
      type: 'composition',
      dur: 3,
      background: '#000',
      camera: { props: { x: 960, y: 540, zoom: 1.2 } },
      elements: [
        { id: 'title', type: 'text', props: { text: 'Title' } },
        { id: 'knot', type: 'code', props: { html: '<canvas></canvas>', x: 960, y: 540, w: 800, h: 400 } },
      ],
    },
    { id: 'music', type: 'audio', attach: { to: 'intro' }, props: { src: 'media/a.mp3' } },
  ],
};

test('alone keeps the element and the groups it sits in, at the time it played, and nothing else', () => {
  const d = isolate(doc, 'knot');
  assert.equal(d.elements!.length, 1);
  const shot = d.elements![0];
  assert.equal(shot.id, 'shot');
  // the sequence's times are written out: the shot still starts after the 2 s intro
  assert.equal(shot.start, '60f');
  assert.equal(shot.end, '150f');
  assert.ok(!d.sequence, 'no longer a sequence: the intro it followed is gone');
  // its camera still moves it; its ground is not painted
  assert.deepEqual(shot.camera, { props: { x: 960, y: 540, zoom: 1.2 } });
  assert.equal(shot.background, undefined);
  assert.deepEqual(
    shot.elements!.map((l) => l.id),
    ['knot'],
  );
  // the original is untouched
  assert.equal(doc.elements!.length, 3);
});

test('alone names an element of this composition; transparent leaves out its ground', () => {
  assert.throws(() => isolate(doc, 'nope'), /element "nope" not found/);
  assert.equal(withoutGround(doc).meta!.background, 'transparent');
  assert.equal(doc.meta!.background, '{md.sys.color.surface}');
});
