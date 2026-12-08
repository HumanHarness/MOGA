import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { compile } from '../core/core.ts';
import type { Doc } from '../core/types.ts';
import { collectDeckMedia } from '../ops/presentation-deck-media.ts';
import { tmpProject } from './helpers.ts';

const videoDoc = (src: string): Doc => ({
  version: 2,
  meta: { width: 320, height: 180, fps: 20, duration: 2 },
  elements: [{ id: 'source-clip', type: 'video', props: { src, x: 160, y: 90, w: 320, h: 180 } }],
});

test('HTML deck refuses remote sources, links, missing media and mislabeled bytes', () => {
  const root = tmpProject();
  const media = path.join(root, 'media');
  fs.mkdirSync(media, { recursive: true });
  const external = path.join(root, 'outside.mp4');
  fs.writeFileSync(external, Buffer.from([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0]));
  fs.writeFileSync(path.join(media, 'bogus.mp4'), '<svg/>');
  const collect = (src: string) => collectDeckMedia(root, compile(videoDoc(src), {}));
  for (const src of ['https://example.test/video.mp4', 'data:video/mp4;base64,YQ==', 'blob:java', external, 'media/../outside.mp4', 'media:/missing'])
    assert.throws(() => collect(src), /links and remote media are not included/);
  assert.throws(() => collect('/media/missing.mp4'), /unavailable on this device/);
  assert.throws(() => collect('/media/bogus.mp4'), /not a valid video\/mp4 container/);
  assert.throws(() => collect('/media/clip.mov'), /supported formats/);
  if (process.platform !== 'win32') {
    fs.symlinkSync(external, path.join(media, 'link.mp4'));
    assert.throws(() => collect('/media/link.mp4'), /cannot embed linked media/);
  }
});
