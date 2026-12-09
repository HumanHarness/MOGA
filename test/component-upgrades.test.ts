// A project published with an earlier version of a sample's component draws with the current one in the web version
// (web/component-upgrades.json): each listed tag is a sample component, and no old key is the current one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { contentKey } from '../ops/components.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const upgrades = JSON.parse(fs.readFileSync(path.join(REPO, 'web/component-upgrades.json'), 'utf8')) as Record<string, string[]>;
const tags = Object.keys(upgrades).filter((t) => t !== '//');

test('the m3e-shape @moga/motion-poster 1.0.0 carries draws with the current one', () => {
  // the content key of project/components/m3e-shape/ in sha256-324394c5… on the Hub
  assert.ok(upgrades['m3e-shape']?.includes('d3c2b3bb4a968282c3f5ef6b1e1fd1b267cb5acbb51e3c21ae8d9a14b1bde056'));
});

test('every upgraded component is a sample component, and its old keys are not its current one', () => {
  for (const tag of tags) {
    const folder = path.join(REPO, 'examples/sample/components', tag);
    assert.ok(fs.existsSync(folder), tag);
    assert.ok(!upgrades[tag].includes(contentKey(folder)), tag);
  }
});
