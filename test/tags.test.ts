// Tags (DP1): one spelling everywhere, kept beside where an item is filed, put on by a person (tag) or the agent (the
// operations that make or change an item), found by browse and search, and kept through renames and deletes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { normaliseTag, normaliseTags, packageTags, TAG_MAX } from '../ops/tags.ts';
import { filmProject, seedComponent, legacyComponent, tmpProject } from './helpers.ts';

const dir = tmpProject('components');
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const rowOf = (b: any, kind: string, name: string) => b.items.find((r: any) => r.kind === kind && r.name === name);

test('a tag is written one way: trimmed, lowercase Latin, hyphens for spaces, any language, short', () => {
  assert.equal(normaliseTag('  Lower Third '), 'lower-third');
  assert.equal(normaliseTag('#Product_Demo'), 'product-demo');
  assert.equal(normaliseTag('片头 动画'), '片头-动画');
  assert.equal(normaliseTag('--a,b--'), 'ab');
  assert.equal(normaliseTag(3), '');
  assert.equal([...normaliseTag('x'.repeat(40))].length, TAG_MAX);
  assert.deepEqual(normaliseTags(['Minimal', 'minimal ', '', 'Bold']), ['minimal', 'bold']);
  assert.deepEqual(normaliseTags('intro, Outro，片头'), ['intro', 'outro', '片头'], 'the old comma-separated text splits');
  assert.deepEqual(normaliseTags(['a', 'b', 'c'], 2), ['a', 'b']);
});

test("a package's tags are its own, then what its items share most", () => {
  assert.deepEqual(packageTags(['Brand'], [['card', 'minimal'], ['card'], ['bold']]), ['brand', 'card', 'minimal', 'bold']);
  assert.deepEqual(packageTags([], [['a'], ['b'], ['b']], 1), ['b']);
});

test('tag puts tags on items, browse lists them on each row and filters by one, with the counts', async () => {
  const [comp] = (await run('list_compositions', {})).map((c: any) => c.name);
  const r = await run('tag', { items: [{ kind: 'composition', name: comp }], add: ['Intro', 'Bold Look'] });
  assert.deepEqual(r.tags, [{ kind: 'composition', name: comp, tags: ['intro', 'bold-look'] }]);
  await run('tag', { items: [{ kind: 'composition', name: comp }], remove: ['bold look'] });
  const b = await run('browse', {});
  assert.deepEqual(rowOf(b, 'composition', comp).tags, ['intro']);
  assert.ok(b.tags.some((t: any) => t.tag === 'intro' && t.count === 1));
  const only = await run('browse', { tag: 'Intro' });
  assert.deepEqual(
    only.items.map((x: any) => `${x.kind}:${x.name}`),
    [`composition:${comp}`],
  );
  assert.ok(only.tags.length >= 1, 'the tag chips stay while one narrows the list');
  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'library', 'folders.json'), 'utf8'));
  assert.deepEqual(stored.tags[`composition:${comp}`], ['intro']);
});

test('search finds an item by its tags, and #tag keeps only tagged hits', async () => {
  const [comp] = (await run('list_compositions', {})).map((c: any) => c.name);
  await run('tag', { items: [{ kind: 'composition', name: comp }], set: ['zebra-stripes'] });
  const hits = await run('search', { q: 'zebra-stripes' });
  assert.ok(hits.some((h: any) => h.kind === 'composition' && h.id === comp));
  const tagged = await run('search', { q: '#zebra-stripes', kind: 'composition' });
  assert.deepEqual(
    tagged.map((h: any) => h.id),
    [comp],
  );
  assert.deepEqual(tagged[0].tags, ['zebra-stripes']);
});

test('the agent tags what it makes; the tags follow a rename and go with a delete', async () => {
  await run('new_composition', { name: 'tagged-one', tags: ['Logo Reveal', 'minimal', 'a', 'b', 'c', 'd'] });
  let row = rowOf(await run('browse', {}), 'composition', 'tagged-one');
  assert.deepEqual(row.tags, ['logo-reveal', 'minimal', 'a', 'b', 'c'], 'at most five from the agent');
  await run('put_composition', {
    name: 'tagged-one',
    tsx: 'export default (<Composition id="tagged-one" width={64} height={64} fps={30} duration={2} />);',
    tags: ['outro'],
  });
  row = rowOf(await run('browse', {}), 'composition', 'tagged-one');
  assert.ok(row.tags.includes('outro') && row.tags.includes('logo-reveal'), 'added to the tags it had');
  await run('rename', { kind: 'composition', from: 'tagged-one', to: 'tagged-two' });
  assert.deepEqual(rowOf(await run('browse', {}), 'composition', 'tagged-two').tags.slice(0, 2), ['logo-reveal', 'minimal']);
  await run('delete_composition', { name: 'tagged-two' });
  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'library', 'folders.json'), 'utf8'));
  assert.equal(stored.tags?.['composition:tagged-two'], undefined);
  assert.equal(stored.tags?.['composition:tagged-one'], undefined);
});

test("a composition's tags, and a description's, show on its row and go when taken off", async () => {
  await run('new_composition', { name: 'tag-card' });
  await run('tag', { items: [{ kind: 'composition', name: 'tag-card' }], add: ['Card'] });
  await run('describe', { ref: 'composition:tag-card', text: 'A plain card', tags: ['Plain Shape'] });
  assert.deepEqual(rowOf(await run('browse', {}), 'composition', 'tag-card').tags, ['card', 'plain-shape']);
  await run('tag', { items: [{ kind: 'composition', name: 'tag-card' }], remove: ['plain-shape'] });
  assert.deepEqual(rowOf(await run('browse', {}), 'composition', 'tag-card').tags, ['card']);
  const said = JSON.parse(fs.readFileSync(path.join(dir, 'descriptions.json'), 'utf8'));
  assert.equal(said['composition:tag-card'].tags, undefined);
  assert.equal(said['composition:tag-card'].text, 'A plain card', 'the description stays');
});

test("a package carries its items' tags, outside its hash, and import puts them on what it brings", async () => {
  const from = createContext(filmProject());
  const to = createContext(filmProject());
  const on = (c: typeof from, name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, c);
  seedComponent(from.project.dir, { ...legacyComponent, tag: 'tag-ticker' });
  await on(from, 'tag', { items: [{ kind: 'component', name: 'tag-ticker' }], add: ['Ticker', 'Finance'] });
  const plain = await on(from, 'pack_component', { tag: 'tag-ticker', version: '1.0.0', preview: false, tags: [] });
  const tagged = await on(from, 'pack_component', { tag: 'tag-ticker', version: '1.0.0', preview: false });
  assert.deepEqual(tagged.tags, ['ticker', 'finance'], "by default, the component's own");
  assert.equal(plain.tags, undefined);
  assert.equal(tagged.hash, plain.hash, 'tags are not content');
  await on(to, 'import_package', { path: tagged.file });
  assert.deepEqual(rowOf(await on(to, 'browse', {}), 'component', 'tag-ticker').tags, ['ticker', 'finance']);

  await on(from, 'folder', { folder: 'tag-kit', items: [{ kind: 'component', name: 'tag-ticker' }] });
  const kit = await on(from, 'pack_folder', { folder: 'tag-kit', version: '1.0.0', preview: false, tags: ['Kit', 'kit'] });
  assert.deepEqual(kit.tags, ['kit'], 'given, the package says exactly those');
  assert.deepEqual(kit.items.find((i: any) => i.name === 'tag-ticker').tags, ['ticker', 'finance']);
  const project = await on(from, 'pack_project_package', { version: '1.0.0', preview: false });
  assert.ok(project.tags.includes('ticker'), "a project package's tags default to its library's");
});
