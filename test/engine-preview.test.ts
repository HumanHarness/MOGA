// The preview through the engine loads a composition's source and every file it imports (ops/engine-preview.ts), by
// path as the Wasm engine's loadFiles resolves them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pickable, sourceFiles } from '../ops/engine-preview.ts';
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
