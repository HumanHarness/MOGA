// Version 1 documents (scenes) read as version 2 (elements and nested compositions), so every older project opens
// and renders as it did, and the first edit writes version 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compile, duration, groupOf, layerOf, migrate, migrateDoc, migrateNote } from '../core/core.ts';
import type { DocV1 } from '../core/types.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const meta = { width: 1920, height: 1080, fps: 30 };

test('one scene becomes the composition itself; a late start moves onto its elements', () => {
  const v1: DocV1 = {
    meta,
    scenes: [
      {
        id: 'only',
        start: 1,
        end: 3,
        background: '#111111',
        camera: { anim: [{ prop: 'zoom', at: 0.5, to: 1.2 }] },
        layers: [{ id: 'a', type: 'rect', props: { x: 1, y: 1, w: 1, h: 1 }, anim: [{ prop: 'x', at: 0.2, to: 9 }] }],
      },
    ],
  };
  const v2 = migrate(v1);
  assert.equal(v2.version, 2);
  assert.equal((v2 as DocV1).scenes, undefined);
  assert.equal(v2.meta?.duration, 3);
  assert.equal(v2.meta?.background, '#111111');
  assert.ok(v2.camera);
  assert.deepEqual(
    v2.elements!.map((l) => [l.id, l.start]),
    [['a', 1]],
  );
  assert.equal(v2.elements![0].anim![0].at, 0.2, 'times inside an element do not change');
  assert.deepEqual(v1.scenes![0].layers![0].start, undefined, 'the input is not changed');
  assert.strictEqual(migrate(v2), v2, 'version 2 comes back as it is');
});

test('several scenes become nested compositions; clashing ids are renamed with what names them', () => {
  const v1: DocV1 = {
    meta,
    scenes: [
      { id: 'one', start: 0, end: 2, layers: [{ id: 'title', type: 'text', props: { text: 'a' } }] },
      {
        id: 'two',
        start: 2,
        end: '120f',
        transition: { type: 'fade', dur: 0.5 },
        layers: [
          { id: 'title', type: 'text', props: { text: 'b' } },
          { id: 'pointer', type: 'rect', clicks: 'title' },
        ],
      },
    ],
  };
  const { doc, renamed } = migrateDoc(v1);
  assert.equal(doc.meta?.duration, '120f');
  assert.deepEqual(
    doc.elements!.map((g) => [g.id, g.type, g.start, g.end, g.background]),
    [
      ['one', 'composition', 0, 2, '{md.sys.color.surface}'],
      ['two', 'composition', 2, '120f', '{md.sys.color.surface}'],
    ],
  );
  assert.deepEqual(renamed, { one: { title: 'one-title' }, two: { title: 'two-title' } });
  const two = doc.elements![1];
  assert.deepEqual(two.transition, { type: 'fade', dur: 0.5 });
  assert.deepEqual(
    two.elements!.map((l) => [l.id, l.clicks]),
    [
      ['two-title', undefined],
      ['pointer', 'two-title'],
    ],
  );
  // a note keeps pointing at what it was about
  assert.deepEqual(migrateNote({ scene: 'two', layer: 'title' }, v1, renamed), { layer: 'two-title' });
  assert.deepEqual(migrateNote({ scene: 'one' }, v1, renamed), { layer: 'one' });
  // compiled: one group per scene, the same windows and length as before
  const c = compile(v1, {});
  assert.equal(duration(c), 4);
  assert.deepEqual(
    c.groups.map((g) => [g.id, g.parent, g.start, g.end]),
    [
      ['', null, 0, 4],
      ['one', '', 0, 2],
      ['two', '', 2, 4],
    ],
  );
  assert.equal(layerOf(c, 'pointer')!.group, 'two');
  assert.equal(groupOf(c, 'two')!.transition?.type, 'fade');
});

test('a project on disk opens as version 2 and the first edit writes version 2', async () => {
  const ctx = createContext(jsonProject());
  try {
    const file = path.join(ctx.project.dir, 'compositions', 'teaser.json');
    assert.ok(Array.isArray(JSON.parse(fs.readFileSync(file, 'utf8')).scenes), 'the example is still version 1 on disk');
    const doc = (await registry.run('get_composition', { name: 'teaser' }, ctx)) as { version: number; elements: { id: string }[] };
    assert.equal(doc.version, 2);
    assert.deepEqual(
      doc.elements.map((g: { id: string }) => g.id),
      ['intro', 'team', 'action', 'endcard'],
    );
    await registry.run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 200 } }, ctx);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.version, 2);
    assert.equal(saved.scenes, undefined);
  } finally {
    ctx.renderer.close();
  }
});

test('the sound track becomes audio elements, heard as before', () => {
  const sounds = [
    { src: '/media/music.mp3', id: 'music-2', at: 0, dur: 15, volume: 0.6, fadeIn: 0.2, fadeOut: 1.5 },
    { src: 'media/hit.wav', id: 'hit', at: 2.5, in: 0.1 },
  ];
  const v2 = { version: 2, meta: { ...meta, duration: 20, sounds }, elements: [{ id: 'music', type: 'text' as const, props: { text: 'x' } }] };
  const { doc } = migrateDoc(v2 as DocV1);
  assert.equal(doc.meta?.sounds, undefined);
  assert.deepEqual(doc.elements!.slice(1), [
    { id: 'music-2', type: 'audio', end: 15, props: { src: '/media/music.mp3', volume: 0.6, fadeIn: 0.2, fadeOut: 1.5 } },
    { id: 'hit', type: 'audio', start: 2.5, props: { src: 'media/hit.wav', in: 0.1 } },
  ]);
  assert.ok(v2.meta.sounds, 'the input is not changed');
  // compiled, the track is what the render mixed before (a sound without dur now plays to the composition's end)
  assert.deepEqual(compile(doc, {}).meta.sounds, [
    { src: '/media/music.mp3', id: 'music-2', at: 0, dur: 15, volume: 0.6, fadeIn: 0.2, fadeOut: 1.5 },
    { src: 'media/hit.wav', id: 'hit', at: 2.5, dur: 17.5, in: 0.1 },
  ]);
  // and an audio element draws nothing
  assert.deepEqual(
    compile(doc, {}).groups[0]!.layers.map((l) => l.id),
    ['music'],
  );
});
