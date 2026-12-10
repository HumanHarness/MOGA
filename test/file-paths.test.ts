// Paths an operation hands out become URLs in the Studio: on Windows too, a thumbnail is out/stills/…, never out\stills\….
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { relPath, toSlashes } from '../ops/rel.ts';
import { exportPath, outPath, urlPath } from '../studio/file-url.ts';

test('a project path is handed out with forward slashes on Windows as on a Mac', () => {
  assert.equal(relPath('D:\\code\\demo', 'D:\\code\\demo\\out\\stills\\hero-1.20.png', path.win32), 'out/stills/hero-1.20.png');
  assert.equal(relPath('/Users/me/demo', '/Users/me/demo/out/stills/hero-1.20.png', path.posix), 'out/stills/hero-1.20.png');
  assert.equal(toSlashes('library\\examples\\ex-1.png'), 'library/examples/ex-1.png');
});

test('a project path becomes a URL path, whichever separator it was saved with', () => {
  assert.equal(outPath('out/stills/hero-1.20.png'), 'files/stills/hero-1.20.png');
  assert.equal(outPath('out\\stills\\hero-1.20.png'), 'files/stills/hero-1.20.png');
  assert.equal(outPath('out\\reference-frames\\a b#1.png'), 'files/reference-frames/a%20b%231.png');
  // only the leading out/ folder is the one served at /files/
  assert.equal(outPath('outtakes/a.png'), 'files/outtakes/a.png');
  assert.equal(urlPath('library\\examples\\ex-1.png'), 'library/examples/ex-1.png');
  assert.equal(urlPath('media/产品 图.png'), `media/${encodeURIComponent('产品 图.png')}`);
});

test('a native export keeps the selected drive, share or POSIX folder', () => {
  for (const folder of ['D:\\', 'D:\\客户 Finals', '\\\\studio\\share\\', '\\\\studio\\share\\Finals']) {
    assert.equal(exportPath(folder, 'promo.mp4'), path.win32.join(folder, 'promo.mp4'));
  }
  for (const folder of ['/', '/Volumes/Finals #1/']) assert.equal(exportPath(folder, 'promo.mp4'), path.posix.join(folder, 'promo.mp4'));
});
