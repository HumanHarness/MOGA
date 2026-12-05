// Tags on MOGA Hub (hub/tags.ts): a package's tags are its newest listed version's; search narrows by one and matches
// them as words; hot tags rank the tags most listed packages carry, lifted by their downloads; migration 0011 fills them
// from the manifests and the moved public projects' old tags. The Worker runs in this process on in-memory SQLite.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dayOf, type Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const tagsOf = async (name: string) =>
  (await env.DB.prepare(`SELECT tag FROM package_tags WHERE name = ? ORDER BY tag`).bind(name).all<{ tag: string }>()).results.map((r) => r.tag);

/** Publishes the project's component price-tag as `name`, with the tags the component has then. */
async function publishTagged(name: string, tags: string[], version = '1.0.0') {
  const d = path.join(ctx.project.dir, 'components', 'price-tag');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'component.js'),
    `export default class extends HTMLElement {\n  renderAt(t, p) {\n    this.textContent = '${name}' + p.v;\n  }\n}\n`,
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({ title: 'Price tag', description: 'A price', properties: { v: { type: 'number', default: 1 } } }),
  );
  await run('tag', { items: [{ kind: 'component', name: 'price-tag' }], set: tags });
  return run('hub_publish', { tag: 'price-tag', version, name, preview: false });
}

test("a package's tags come from its manifest; search narrows by one and finds them as words", async () => {
  await publishTagged('tagged-a', ['Data', 'card']);
  await publishTagged('tagged-b', ['data', 'Chart']);
  await publishTagged('tagged-c', ['card']);
  await publishTagged('tagged-d', ['one-off']);
  assert.deepEqual(await tagsOf('tagged-a'), ['card', 'data']);
  const names = async (q: Record<string, string>) =>
    ((await (await fetch(`${base}/v1/packages?${new URLSearchParams(q)}`)).json()) as { packages: { name: string; tags: string[] }[] }).packages
      .map((p) => p.name)
      .sort();
  assert.deepEqual(await names({ tag: 'Data' }), ['tagged-a', 'tagged-b']);
  assert.deepEqual(await names({ q: 'chart' }), ['tagged-b'], 'a word that is a tag finds it');
  const hit = await run('hub_search', { query: '', tag: 'card' });
  assert.deepEqual(hit.packages.map((p: { name: string }) => p.name).sort(), ['tagged-a', 'tagged-c']);
  assert.deepEqual(hit.packages.find((p: { name: string }) => p.name === 'tagged-a').tags, ['data', 'card']);
});

test('hot tags: carried by at least two listed packages, lifted by downloads in the last 30 days', async () => {
  let hot = await run('hub_hot_tags', {});
  assert.deepEqual(
    hot.tags.map((t: { tag: string }) => t.tag),
    ['card', 'data'],
    'one-off and chart are carried by one package each',
  );
  await env.DB.prepare(`INSERT INTO downloads (name, day, count) VALUES ('tagged-b', ?, 40)`).bind(dayOf(3)).run();
  await env.DB.prepare(`INSERT INTO downloads (name, day, count) VALUES ('tagged-c', ?, 400)`).bind(dayOf(45)).run();
  hot = await run('hub_hot_tags', {});
  assert.deepEqual(
    hot.tags.map((t: { tag: string }) => t.tag),
    ['data', 'card'],
    "this month's downloads lift data; card's are too old",
  );
  assert.deepEqual(hot.tags[0], { tag: 'data', packages: 2, downloads: 40 });
  assert.deepEqual((await run('hub_hot_tags', { kind: 'project' })).tags, []);
});

test('tags follow the newest listed version, and go with the package', async () => {
  await publishTagged('tagged-c', ['bold'], '1.1.0');
  assert.deepEqual(await tagsOf('tagged-c'), ['bold']);
  await run('hub_yank', { name: 'tagged-c@1.1.0', reason: 'wrong' });
  assert.deepEqual(await tagsOf('tagged-c'), ['card'], 'back to the version listed now');
  await run('hub_delete', { name: 'tagged-d' });
  assert.deepEqual(await tagsOf('tagged-d'), []);
});

test("migration 0011 fills tags from the newest manifests and the moved projects' old tags", () => {
  const dir = path.join(import.meta.dirname, '..', 'hub', 'migrations');
  const db = new DatabaseSync(':memory:');
  const files = fs.readdirSync(dir).sort();
  for (const m of files.filter((f) => f < '0011')) db.exec(fs.readFileSync(path.join(dir, m), 'utf8'));
  const t = '2026-01-01';
  db.exec(
    `INSERT INTO packages (name, kind, tag, latest, created_at, updated_at) VALUES ('kit', 'bundle', '', '1.0.0', '${t}', '${t}'), ('moved', 'project', '', '1.0.0', '${t}', '${t}')`,
  );
  db.exec(
    `INSERT INTO versions (name, version, hash, size, manifest, created_at) VALUES ('kit', '1.0.0', 'h1', 1, '{"tags":["Motion Kit","data"]}', '${t}'), ('moved', '1.0.0', 'h2', 1, '{}', '${t}')`,
  );
  db.exec(
    `INSERT INTO projects (id, owner, name, tags, package, created_at, updated_at) VALUES ('pj_1', 'u', 'x', 'Launch Film, promo ,,', 'moved', '${t}', '${t}')`,
  );
  db.exec(
    fs.readFileSync(
      path.join(
        dir,
        files.find((f) => f.startsWith('0011'))!,
      ),
      'utf8',
    ),
  );
  const rows = db.prepare(`SELECT name, tag FROM package_tags ORDER BY name, tag`).all();
  assert.deepEqual(
    rows.map((r) => `${r.name}:${r.tag}`),
    ['kit:data', 'kit:motion-kit', 'moved:launch-film', 'moved:promo'],
  );
});

test('the same content published again with new tags or a description updates them, with no new version', async () => {
  await publishTagged('tagged-again', ['first']);
  const again = await publishTagged('tagged-again', ['second', 'third']);
  assert.equal(again.already, true, 'the same files: no new version');
  assert.deepEqual(await tagsOf('tagged-again'), ['second', 'third']);
  const card = (await run('hub_info', { name: 'tagged-again' })) as { tags: string[]; hash: string; versions: unknown[] };
  assert.deepEqual(card.tags, ['second', 'third']);
  assert.equal(card.versions.length, 1);
  // the file served carries them too, so an import puts them on what it brings
  const to = createContext(tmpProject());
  await registry.run('hub_import', { name: 'tagged-again' }, to);
  const row = ((await registry.run('browse', {}, to)) as { items: { kind: string; name: string; tags: string[] }[] }).items.find(
    (r) => r.kind === 'component' && r.name === 'price-tag',
  );
  assert.deepEqual(row?.tags, ['second', 'third']);
  // and a description said after it was published
  await run('describe', { ref: 'component:price-tag', text: 'A price that counts up' });
  assert.equal((await publishTagged('tagged-again', ['second', 'third'])).already, true);
  const hits = (await run('hub_search', { query: 'counts up' })) as { packages: { name: string; described?: string }[] };
  assert.equal(hits.packages.find((p) => p.name === 'tagged-again')?.described, 'A price that counts up');
});

test("a media package carries its files' tags and the ones they share", async () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  for (const n of ['dot-a.png', 'dot-b.png']) {
    await run('import_file', { name: n, data: PNG });
    await run('tag', { items: [{ kind: 'media', name: `media/${n}` }], add: ['Dot', n.slice(0, 5)] });
  }
  const r = await run('pack_media', { files: ['media/dot-a.png', 'media/dot-b.png'], version: '1.0.0', name: 'tagged-dots' });
  assert.deepEqual(r.tags.slice(0, 1), ['dot'], 'what both carry comes first');
  assert.deepEqual(
    r.items.map((i: { tags?: string[] }) => i.tags),
    [
      ['dot', 'dot-a'],
      ['dot', 'dot-b'],
    ],
  );
});
