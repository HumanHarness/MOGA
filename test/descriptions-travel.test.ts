// Descriptions travel like tags: a package carries what describe said of its items (outside the hash), an import
// writes it back where the project has none of its own, import_file takes one, and MOGA Hub searches and shows them.
// The Worker runs in this process on in-memory SQLite; no ffmpeg (a picture only).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { readDescriptions } from '../ops/descriptions.ts';
import { seedComponent, legacyComponent, tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const from = createContext(tmpProject('components'));
const to = createContext(tmpProject('components'));
const on = (c: typeof from, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);
// a 1×1 PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('a component package carries its description outside the hash; an import writes it where none is', async () => {
  seedComponent(from.project.dir, { ...legacyComponent, tag: 'desc-ticker' });
  const plain = await on(from, 'pack_component', { tag: 'desc-ticker', version: '1.0.0', preview: false });
  await on(from, 'describe', { ref: 'component:desc-ticker', text: 'A price ticker that rolls its digits on a spring' });
  const said = await on(from, 'pack_component', { tag: 'desc-ticker', version: '1.0.0', preview: false });
  assert.equal(plain.described, undefined);
  assert.deepEqual(said.described, { text: 'A price ticker that rolls its digits on a spring' });
  assert.equal(said.hash, plain.hash, 'a description is not content');
  assert.equal((await on(from, 'package_tags', { tag: 'desc-ticker' })).description, 'A price ticker that rolls its digits on a spring');
  await on(to, 'import_package', { path: said.file });
  assert.equal(readDescriptions(to.project)['component:desc-ticker']?.text, 'A price ticker that rolls its digits on a spring');
  // one the person wrote here stays
  await on(to, 'describe', { ref: 'component:desc-ticker', text: 'Our ticker' });
  await on(to, 'import_package', { path: said.file, replace: true });
  assert.equal(readDescriptions(to.project)['component:desc-ticker']?.text, 'Our ticker');
});

test("a bundle carries each item's description, and the library rows show it", async () => {
  await on(from, 'import_file', { name: 'sunset.png', data: PNG, description: 'A sunset over the sea, warm orange', tags: ['Sky'] });
  const row = (await on(from, 'browse', {})).items.find((r: any) => r.name === 'media/sunset.png');
  assert.equal(row.described, 'A sunset over the sea, warm orange');
  assert.deepEqual(row.tags, ['sky']);
  await on(from, 'folder', {
    folder: 'desc-kit',
    items: [
      { kind: 'media', name: 'media/sunset.png' },
      { kind: 'component', name: 'desc-ticker' },
    ],
  });
  const kit = await on(from, 'pack_folder', { folder: 'desc-kit', version: '1.0.0', preview: false });
  assert.deepEqual(kit.items.find((i: any) => i.name === 'sunset.png').described, { text: 'A sunset over the sea, warm orange' });
  const fresh = createContext(tmpProject('components'));
  await on(fresh, 'import_package', { path: kit.file });
  const all = readDescriptions(fresh.project);
  assert.ok(Object.values(all).some((d) => d.text === 'A sunset over the sea, warm orange'));
});

test('MOGA Hub finds a package by what its items show, and its cards and items say it', async () => {
  await on(from, 'hub_publish', { tag: 'desc-ticker', version: '1.0.0', name: 'desc-ticker', preview: false });
  await on(from, 'hub_publish', { folder: 'desc-kit', version: '1.0.0', name: 'desc-kit', preview: false, item_covers: false });
  const hits = await on(to, 'hub_search', { query: 'rolls its digits' });
  assert.deepEqual(hits.packages.map((p: any) => p.name).sort(), ['desc-kit', 'desc-ticker']);
  assert.equal(hits.packages.find((p: any) => p.name === 'desc-ticker').described, 'A price ticker that rolls its digits on a spring');
  const items = await on(to, 'hub_items', { query: 'sunset over the sea' });
  assert.equal(items.items.length, 1);
  assert.equal(items.items[0].description, 'A sunset over the sea, warm orange');
  assert.deepEqual(items.items[0].tags, ['sky']);
  assert.equal((await on(to, 'hub_items', { query: 'sky' })).items.length, 1, 'an item is found by its tags');
});
