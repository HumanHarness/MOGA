// The earlier versions of the sample projects' components kept for the web version (web/shipped-components/README.md):
// each folder must keep the exact bytes a published package carries, or the build made for it matches nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { contentKey } from '../ops/components.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const at = (v: string, tag: string) => path.join(REPO, 'web/shipped-components', v, 'components', tag);

test('the kept m3e-shape is the one @moga/motion-poster 1.0.0 carries, byte for byte', () => {
  // the content key of project/components/m3e-shape/ in sha256-324394c5… on the Hub
  assert.equal(contentKey(at('m3e-2026-12-07', 'm3e-shape')), 'd3c2b3bb4a968282c3f5ef6b1e1fd1b267cb5acbb51e3c21ae8d9a14b1bde056');
});

test('the sample m3e-shape of #846 is kept apart from the one the sample has now', () => {
  assert.notEqual(contentKey(at('m3e-2026-12-09', 'm3e-shape')), contentKey(path.join(REPO, 'examples/sample/components/m3e-shape')));
});
