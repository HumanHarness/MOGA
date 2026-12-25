// export_item, read_item, pack_component, pack_project and export_html over HTTP and the Studio's Hono client, the
// calls the Studio's 导出 menu and its slide deck export make: each writes from the project of the request URL, answers
// what it wrote, and keeps its refusals' words; an input the schema does not take is refused before anything is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

test('the export menu writes bundles, packages, projects and decks through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(jsonProject());
  // the second project is named apart and has a composition of its own, so each answer says which project wrote it
  const dir = jsonProject();
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ ...meta, name: 'Elsewhere' }));
  fs.copyFileSync(path.join(dir, 'compositions', 'teaser.json'), path.join(dir, 'compositions', 'only-here.json'));
  const other = createContext(dir);
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-export-rpc-'));
  try {
    // a composition and an asset go out as bundles from the project the URL names: a folder, or one .zip with its size
    const bundle = await (await requestOperation(scoped, 'export_item', { kind: 'composition', name: 'only-here', to })).json();
    assert.ok(bundle.ok && 'files' in bundle.result);
    assert.deepEqual([bundle.result.bundle, bundle.result.components], [path.join(to, 'only-here.moga'), ['m3e-button']]);
    assert.ok(fs.statSync(bundle.result.bundle).isDirectory());
    const mine = await (await requestOperation(base, 'export_item', { kind: 'composition', name: 'only-here', to })).json();
    assert.equal(mine.ok, false);
    const zipped = await (await plain(base, 'export_item', { kind: 'asset', name: 'title', to, zip: true })).json();
    assert.equal(zipped.ok, true);
    assert.equal(zipped.result.bundle, path.join(to, 'title.moga.zip'));
    assert.equal(zipped.result.bytes, fs.statSync(zipped.result.bundle).size);
    const unnamed = await (await requestOperation(base, 'export_item', { kind: 'composition' })).json();
    assert.deepEqual(unnamed.ok ? null : unnamed.error, 'give name: the composition or asset to export');
    const kind = await (await plain(base, 'export_item', { kind: 'film', name: 'teaser' })).json();
    assert.deepEqual([kind.ok, kind.error], [false, 'invalid input for export_item: kind must be one of "composition", "asset", "taste"']);

    // the component list, one component in full with the package it came from, and one that is not there
    const listed = await (await plain(base, 'search', { kind: 'component' })).json();
    assert.ok(listed.ok && Array.isArray(listed.result));
    assert.ok(listed.result.some((c: any) => c.tag === 'm3e-button' && 'animatable' in c && c.package?.name === '@m3e/button'));
    const button = await (await requestOperation(base, 'read_item', { kind: 'component', name: 'm3e-button' })).json();
    assert.ok(button.ok && !Array.isArray(button.result));
    assert.equal(button.result.name, 'm3e-button');
    assert.deepEqual(button.result.package, { name: '@m3e/button', version: '0.0.1', modified: false });
    assert.ok(button.result.text.length > 0 && button.result.files!.length > 0);
    const unknown = await (await plain(base, 'read_item', { kind: 'component', name: 'nope-tag' })).json();
    assert.deepEqual(unknown, { ok: false, error: 'unknown component "nope-tag"', ref: unknown.ref });

    // a component packs to a .mogapkg with its manifest; a version that is not major.minor.patch is refused by name
    const packed = await (await requestOperation(base, 'pack_component', { tag: 'm3e-button', version: '1.0.1', to, preview: false })).json();
    assert.ok(packed.ok);
    assert.equal(packed.result.file, path.join(to, 'm3e-button-1.0.1.mogapkg'));
    assert.equal(packed.result.bytes, fs.statSync(packed.result.file).size);
    assert.deepEqual([packed.result.kind, packed.result.version, packed.result.license, packed.result.previews], ['component', '1.0.1', 'MIT', []]);
    assert.ok(packed.result.files.includes('schema.json'));
    const version = await (await plain(base, 'pack_component', { tag: 'm3e-button', version: 'one', preview: false })).json();
    assert.equal(version.error, 'invalid version "one": use major.minor.patch, e.g. 1.0.0');
    const license = await (await plain(base, 'pack_component', { tag: 'm3e-button', version: '1.0.0', license: 'proprietary' })).json();
    assert.equal(license.ok, false);
    assert.match(license.error, /^invalid input for pack_component: license must be one of "MIT"/);

    // the whole project the URL names goes out as one .moga file named after it
    const project = await (await requestOperation(scoped, 'pack_project', { to })).json();
    assert.ok(project.ok);
    assert.equal(project.result.file, path.join(to, 'Elsewhere.moga'));
    assert.equal(project.result.bytes, fs.statSync(project.result.file).size);
    const empty = await (await plain(base, 'pack_project', { to: '' })).json();
    assert.deepEqual([empty.ok, empty.error], [false, 'invalid input for pack_project: to must NOT have fewer than 1 characters']);

    // a slide deck is one HTML file whose pages start at the breaks; executable components are refused until trusted
    const out = path.join(to, 'deck.html');
    const deck = await (await requestOperation(base, 'export_html', { composition: 'teaser', out, allow_components: true, breaks: [2] })).json();
    assert.ok(deck.ok);
    assert.deepEqual(deck.result.pages, [
      { from: 0, to: 60 },
      { from: 60, to: 320 },
    ]);
    assert.deepEqual([path.resolve(ctx.project.dir, deck.result.out), deck.result.playback, deck.result.fps], [out, 'moga-stage', 30]);
    assert.ok(fs.readFileSync(out, 'utf8').startsWith('<!'));
    const untrusted = await (await plain(base, 'export_html', { composition: 'teaser', out })).json();
    assert.equal(untrusted.error, 'This HTML deck uses executable project components. Use --allow_components only for components you trust.');
    const named = await (await requestOperation(base, 'export_html', { composition: 'teaser', out: path.join(to, 'deck.txt'), allow_components: true })).json();
    assert.deepEqual(named.ok ? null : named.error, 'name the output <name>.html');
    const breaks = await (await plain(base, 'export_html', { composition: 'teaser', breaks: ['soon'] })).json();
    assert.equal(breaks.ok, false);
    assert.match(breaks.error, /^invalid input for export_html: breaks/);
  } finally {
    srv.close();
    fs.rmSync(to, { recursive: true, force: true });
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
