// The preview through the engine loads a composition's source and every file it imports (ops/engine-preview.ts), by
// path as the Wasm engine's loadFiles resolves them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickable, referencePreview, sourceFiles } from '../ops/engine-preview.ts';
import type { Compiled } from '../core/types.ts';

test('a converted composition comes with every component it imports, the packs included', () => {
  const main = path.join(import.meta.dirname, '../engine/fixture/projects/sample/moga-promo.tsx');
  const { entry, files } = sourceFiles(main);
  assert.ok(entry.endsWith('/engine/fixture/projects/sample/moga-promo.tsx'));
  assert.ok(files[entry]?.includes('<Composition'));
  const keys = Object.keys(files);
  assert.ok(keys.some((k) => k.endsWith('/engine/fixture/projects/sample/el-ch1.tsx')));
  assert.ok(keys.some((k) => k.endsWith('/engine/library/m3e/circle.tsx')));
  // forward slashes and no `..`: the engine joins an import onto its importer's path
  assert.ok(keys.every((k) => !k.includes('\\') && !k.includes('/../')));
});

test('the engine page can pick each element of a scene, named with its scene', () => {
  const compiled = {
    groups: [
      { id: '', layers: [] },
      { id: 'opening', layers: [{ id: 'title' }, { id: 'logo' }] },
      { id: 'close', layers: [{ id: 'end' }] },
    ],
  } as unknown as Compiled;
  assert.deepEqual(pickable(compiled), { title: 'opening', logo: 'opening', end: 'close' });
});

test('a reference video is a composition of its own size, rate and length that draws it whole, with its sound', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ref-'));
  fs.mkdirSync(path.join(dir, 'media'));
  const clip = path.join(dir, 'media', 'clip.mp4');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x180:rate=25:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=duration=2',
    '-shortest',
    '-pix_fmt',
    'yuv420p',
    clip,
  ]);
  const { entry, files, sounds } = referencePreview(dir, 'media/clip.mp4', []);
  const text = files[entry]!;
  assert.match(text, /<Composition id="reference" width=\{320\} height=\{180\} fps=\{25\} duration=\{2(\.\d+)?\}>/);
  assert.match(text, /<Video id="reference-video" src=\{"[^"]+\/media\/clip\.mp4"\} x=\{160\} y=\{90\} w=\{320\} h=\{180\} \/>/);
  assert.deepEqual(
    sounds.map((s) => [s.id, s.src, s.video]),
    [['reference-video', 'media/clip.mp4', true]],
  );
  // an absolute path outside the project is drawn only when the project links it
  assert.throws(() => referencePreview(dir, path.join(os.tmpdir(), 'elsewhere.mp4'), []), /not linked/);
  fs.rmSync(dir, { recursive: true, force: true });
});
