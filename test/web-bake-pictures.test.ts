import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../core/core.ts';
import type { Layer } from '../core/types.ts';
import { bakePictures } from '../web/src/export-frames.ts';

const film = (layer: Layer) => compile({ version: 2, meta: { width: 64, height: 48, duration: 1, fps: 30 }, elements: [layer] }, {});
test('preview frame reuse is scoped by project, view, capture backend and cache budget', () => {
  const c = film({ id: 'box', type: 'shape', props: { x: 32, y: 24 } });
  const half = { scale: 0.5, theme: 'light' } as const;
  const frames = bakePictures(c, 'one', half, 'stage')!;
  // Share a small underlying allocation while testing the real byte accounting.
  const block = new Blob([new Uint8Array(1024 * 1024)]);
  const large = new Blob(Array(24).fill(block));
  frames.savePng(0, 32, 24, large);
  frames.savePng(1, 32, 24, large);
  assert.equal(frames.png(0), large);
  frames.savePng(2, 32, 24, large);
  assert.equal(frames.png(1), undefined);
  assert.equal(frames.png(0), large);
  assert.equal(bakePictures(c, 'two', half, 'stage')!.png(0), undefined);
  assert.equal(bakePictures(c, 'one', half, 'host')!.png(0), undefined);
  for (const change of [{ scale: 1 }, { theme: 'dark' as const }, { group: 'shot' }, { motion: 'off' }, { previewScale: 0.25 }, { fresh: true }]) {
    assert.equal(bakePictures(c, 'one', { ...half, ...change }, 'stage')!.png(0), undefined);
  }
});
test('preview frames with scripts or unverified media retain their normal bake path', () => {
  for (const type of ['video', 'image', 'code', 'html', 'component'] as const) {
    const c = film({ id: 'layer', type, props: { src: '/media/example', html: '<p>Hello</p>', tag: 'example' } });
    assert.equal(bakePictures(c, 'one', { scale: 1 }, 'stage'), undefined, type);
  }
});
