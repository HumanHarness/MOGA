import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readAny } from '../ops/package-format.ts';
import { packSource } from '../ops/source-packages.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { coverSource, layerCovers } from '../scripts/source-covers.ts';

const library = path.join(import.meta.dirname, '../engine/library');

test('cover examples import only the packaged layer and leave its source intact', () => {
  for (const [folder, components] of Object.entries({
    'kinetic-type': ['keyword-captions', 'type-writer'],
    transitions: ['light-sweep', 'whip-blur'],
    backgrounds: ['light-sweep'],
    'industrial-ui': ['shutter-wipe', 'outline-word'],
    'product-ui': ['toast-note'],
  })) {
    const name = '@moga/' + folder;
    const dir = path.join(library, folder);
    const { bytes } = packSource(dir, { name, version: '2.0.0', title: folder, description: folder }, { skip: ['generate'] });
    const { files } = readAny(bytes);
    for (const component of components) {
      const file = component + '.tsx';
      assert.deepEqual(Buffer.from(files[file]!), fs.readFileSync(path.join(dir, file)));
      for (const theme of ['light', 'dark'] as const) {
        const source = coverSource(name, component, 6, theme);
        const tree = parseTsx(source);
        assert.deepEqual(
          tree.tops.map((t) => t.id),
          ['import:./packages/' + name + '/' + file],
        );
        const children = tree.root[0]!.children;
        if (component === 'light-sweep')
          assert.deepEqual(
            children.map((c) => c.tag),
            folder === 'transitions' ? ['Rect', 'LightSweep'] : ['LightSweep'],
          );
        if (component === 'keyword-captions') {
          const attrs = children[0]!.attrs;
          for (const key of ['units', 'info', 'spans']) assert.ok(JSON.parse(attrs[key]!.slice(1, -1)).length);
        }
      }
    }
  }
});

test('a missing layer or failed render leaves no temporary package or cover composition', (t) => {
  using root = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'cover-test-'));
  t.mock.method(os, 'tmpdir', () => root.path);
  const old = process.env.MOGA_GPU;
  // Node rejects the engine's --source flag before reading the file.
  process.env.MOGA_GPU = process.execPath;
  try {
    assert.throws(() => layerCovers(path.join(library, 'kinetic-type'), ['missing']), /missing\.tsx/);
    assert.deepEqual(fs.readdirSync(root.path), []);
    assert.throws(() => layerCovers(path.join(library, 'kinetic-type'), ['keyword-captions'], '@moga/kinetic-type'), /Command failed/);
    assert.deepEqual(fs.readdirSync(root.path), []);
  } finally {
    if (old === undefined) delete process.env.MOGA_GPU;
    else process.env.MOGA_GPU = old;
  }
});
