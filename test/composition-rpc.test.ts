// get_composition, new_composition, put_composition, separate_compositions, set_format, import_item, delete_composition,
// delete_asset and delete_reference over HTTP and the Studio's Hono client, the calls the format dialog, the library, the
// project's opening and the Studio's window tests make: each reads or writes the project of the request URL, answers what
// it made, copied or deleted, and keeps its refusals' words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

test('the format dialog and the library make, read, resize, copy in and delete through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(jsonProject());
  const other = createContext(jsonProject());
  const mine = (await registry.run('open_project', { dir: ctx.project.dir }, ctx)) as { id: string };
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
  try {
    // a composition is started in the project the URL names, with its format, and read back whole or one element
    const made = await (await requestOperation(scoped, 'new_composition', { name: 'fresh', width: 1280, height: 720, fps: 24 })).json();
    assert.ok(made.ok);
    assert.deepEqual([made.result.name, made.result.meta?.width, made.result.meta?.height, made.result.meta?.fps], ['fresh', 1280, 720, 24]);
    assert.ok(other.project.list('compositions').includes('fresh'));
    assert.ok(!ctx.project.list('compositions').includes('fresh'));
    const twice = await (await plain(scoped, 'new_composition', { name: 'fresh' })).json();
    assert.deepEqual([twice.ok, twice.error], [false, 'composition "fresh" exists already']);
    const odd = await (await requestOperation(base, 'new_composition', { name: 'odd', width: 1281, height: 720 })).json();
    assert.deepEqual(odd.ok ? null : odd.error, 'a side of 1281 px: sizes must be even (1920, 1080)');
    const read = await (await requestOperation(scoped, 'get_composition', { name: 'fresh' })).json();
    assert.ok(read.ok && 'meta' in read.result);
    assert.deepEqual(read.result.elements, []);
    const element = await (await requestOperation(base, 'get_composition', { name: 'teaser', element: 'headline' })).json();
    assert.ok(element.ok && 'element' in element.result);
    assert.equal(element.result.element.id, 'headline');
    assert.match(element.result.path, /^\/elements\//);
    const nowhere = await (await plain(scoped, 'get_composition', { name: 'teaser', element: 'nope' })).json();
    assert.match(nowhere.error, /^no element "nope" in teaser \(elements: intro, /);
    const named = await (await plain(base, 'get_composition', { name: 'bad name!' })).json();
    assert.equal(named.error, 'invalid input for get_composition: name must match pattern "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"');

    // a whole document is written into the project the URL names, made or replaced; one without elements or scenes is refused
    const doc = { version: 2, meta: { width: 640, height: 360, fps: 30, duration: 2 }, elements: [] };
    const put = await (await requestOperation(scoped, 'put_composition', { name: 'whole', composition: doc })).json();
    assert.deepEqual(put.ok && 'meta' in put.result ? [put.result.meta?.width, put.result.elements] : null, [640, []]);
    const again = await (
      await requestOperation(scoped, 'put_composition', { name: 'whole', composition: { ...doc, meta: { ...doc.meta, width: 320 } } })
    ).json();
    assert.deepEqual(again.ok && 'meta' in again.result ? again.result.meta?.width : null, 320);
    assert.ok(other.project.list('compositions').includes('whole'));
    assert.ok(!ctx.project.list('compositions').includes('whole'));
    const hollow = await (await plain(scoped, 'put_composition', { name: 'whole', composition: { meta: doc.meta } })).json();
    assert.deepEqual(
      [hollow.ok, hollow.error],
      [false, "invalid input for put_composition: composition must have required property 'elements', or must have required property 'scenes'"],
    );

    // the inline compositions of the project in the URL become files of their own, once: a second call finds none
    const separate = await (await requestOperation(scoped, 'separate_compositions', {})).json();
    assert.ok(separate.ok && separate.result.created.length > 0);
    assert.ok(separate.result.created.every((n) => other.project.list('compositions').includes(n)));
    const repeated = await (await requestOperation(scoped, 'separate_compositions', {})).json();
    assert.deepEqual(repeated.ok ? repeated.result.created : repeated.error, []);

    // its format changes in the same project; a frame rate past 120 is refused by the schema
    const squared = await (await requestOperation(scoped, 'set_format', { composition: 'fresh', format: 'square' })).json();
    assert.ok(squared.ok);
    assert.deepEqual([squared.result.composition, squared.result.meta?.width, squared.result.meta?.height], ['fresh', 1080, 1080]);
    const fast = await (await plain(scoped, 'set_format', { composition: 'fresh', fps: 500 })).json();
    assert.deepEqual([fast.ok, fast.error], [false, 'invalid input for set_format: fps must be <= 120']);

    // an asset of the first project is copied into the second, which the URL names; it needs project or bundle
    const copied = await (await requestOperation(scoped, 'import_item', { project: mine.id, kind: 'asset', name: 'subtitle', as: 'sub2' })).json();
    assert.ok(copied.ok && 'kind' in copied.result);
    assert.deepEqual([copied.result.kind, copied.result.name, copied.result.from.name], ['assets', 'sub2', 'subtitle']);
    assert.ok(other.project.list('assets').includes('sub2'));
    const neither = await (await requestOperation(scoped, 'import_item', {})).json();
    assert.deepEqual(neither.ok ? null : neither.error, 'give project (an id from search kind project) or bundle (a .moga folder), one of them');
    const id = await (await plain(scoped, 'import_item', { project: 'nope', kind: 'asset', name: 'x' })).json();
    assert.deepEqual([id.ok, id.error], [false, 'invalid input for import_item: project must match pattern "^p[0-9a-f]{10}$"']);

    // deleting: a composition and an asset of the project in the URL; an asset still shown is refused, naming where
    const gone = await (await requestOperation(scoped, 'delete_composition', { name: 'fresh' })).json();
    assert.equal(gone.ok && gone.result.deleted, 'fresh');
    assert.ok(!other.project.list('compositions').includes('fresh'));
    const asset = await (await requestOperation(scoped, 'delete_asset', { name: 'sub2' })).json();
    assert.equal(asset.ok && asset.result.deleted, 'sub2');
    assert.ok(ctx.project.list('assets').includes('subtitle'));
    const shown = await (await requestOperation(base, 'delete_asset', { name: 'title' })).json();
    assert.deepEqual(shown.ok ? null : shown.error, 'asset "title" is still shown in teaser, teaser-slash: remove those elements first');
    const examples = await (await plain(base, 'delete_composition', { name: 'teaser', examples: 'some' })).json();
    assert.deepEqual([examples.ok, examples.error], [false, 'invalid input for delete_composition: examples must be one of "keep", "delete"']);

    // a reference under media/ is deleted; one that is neither linked nor there is refused by name
    fs.mkdirSync(path.join(other.project.dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(other.project.dir, 'media', 'ref.mov'), 'x');
    const ref = await (await requestOperation(scoped, 'delete_reference', { path: 'media/ref.mov' })).json();
    assert.ok(ref.ok && 'deleted' in ref.result);
    assert.equal(ref.result.deleted, 'media/ref.mov');
    assert.ok(!fs.existsSync(path.join(other.project.dir, 'media', 'ref.mov')));
    const none = await (await requestOperation(scoped, 'delete_reference', { path: 'media/ref.mov' })).json();
    assert.deepEqual(none.ok ? null : none.error, '"media/ref.mov" is neither a linked reference nor a video under media/');
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});

test('new_composition opens with the chosen timeline and a first empty track only for tracks', async (t) => {
  const { createHandler, listen } = await import('../server/http.ts');
  const ctx = createContext(jsonProject());
  const srv = await listen(createHandler(ctx.project, { registry, ctx }));
  t.after(async () => {
    srv.close();
    await ctx.renderer.close();
  });
  const address = srv.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  for (const tsx of [false, true]) {
    for (const timeline of [undefined, 'layers', 'tracks'] as const) {
      const name = `${tsx ? 'tsx' : 'json'}-${timeline ?? 'default'}`;
      const made = await (await requestOperation(base, 'new_composition', { name, tsx, timeline })).json();
      assert.ok(made.ok, JSON.stringify(made));
      const opened = await (await requestOperation(base, 'timeline_rows', { composition: name })).json();
      assert.ok(opened.ok, JSON.stringify(opened));
      assert.equal(opened.result.layout, timeline ?? 'layers');
      assert.deepEqual(
        opened.result.rows.map((r) => [r.id, r.clips]),
        timeline === 'tracks' ? [['v1', []]] : [],
      );
      if (tsx) {
        const source = fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.tsx'), 'utf8');
        if (timeline === 'tracks') {
          assert.match(source, /timeline="tracks"/);
          assert.match(source, /<Track id="v1" \/>/);
        } else assert.doesNotMatch(source, /timeline=|<Track/);
      }
    }
  }
});
