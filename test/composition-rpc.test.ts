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
import { filmProject } from './helpers.ts';

test('the format dialog and the library make, read, resize, copy in and delete through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(filmProject());
  const other = createContext(filmProject());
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
    const there = (c: typeof ctx, name: string) => fs.existsSync(path.join(c.project.dir, 'compositions', `${name}.tsx`));
    assert.ok(there(other, 'fresh') && !there(ctx, 'fresh'));
    const twice = await (await plain(scoped, 'new_composition', { name: 'fresh' })).json();
    assert.deepEqual([twice.ok, twice.error], [false, 'composition "fresh" exists already']);
    const odd = await (await requestOperation(base, 'new_composition', { name: 'odd', width: 1281, height: 720 })).json();
    assert.deepEqual(odd.ok ? null : odd.error, 'a side of 1281 px: sizes must be even (1920, 1080)');
    const read = await (await requestOperation(scoped, 'get_composition', { name: 'fresh' })).json();
    assert.ok(read.ok && 'text' in read.result);
    assert.deepEqual(read.result.tree.root[0]!.children, []);
    const element = await (await requestOperation(base, 'get_composition', { name: 'teaser', element: 'headline' })).json();
    assert.ok(element.ok && 'tsx' in element.result);
    assert.equal(element.result.tsx.id, 'headline');
    const nowhere = await (await plain(scoped, 'get_composition', { name: 'teaser', element: 'nope' })).json();
    assert.match(nowhere.error, /`nope`/);
    const named = await (await plain(base, 'get_composition', { name: 'bad name!' })).json();
    assert.equal(named.error, 'invalid input for get_composition: name must match pattern "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"');

    // a whole file is written into the project the URL names, made or replaced; one that does not compile changes nothing
    const whole = (width: number) => `export default (<Composition id="whole" width={${width}} height={360} fps={30} duration={2} />);`;
    for (const width of [640, 320]) {
      const put = await (await requestOperation(scoped, 'put_composition', { name: 'whole', tsx: whole(width) })).json();
      assert.ok(put.ok, JSON.stringify(put));
      assert.equal(put.result.tree.root[0]!.attrs.width, `{${width}}`);
    }
    assert.ok(there(other, 'whole') && !there(ctx, 'whole'));
    const hollow = await (await plain(scoped, 'put_composition', { name: 'whole' })).json();
    assert.deepEqual([hollow.ok, hollow.error], [false, "invalid input for put_composition: input must have required property 'tsx'"]);
    const kept = fs.readFileSync(path.join(other.project.dir, 'compositions/whole.tsx'), 'utf8');
    const broken = await (
      await requestOperation(scoped, 'put_composition', { name: 'whole', tsx: whole(320).replace('/>', '><Nope id="x" /></Composition>') })
    ).json();
    assert.ok(!broken.ok);
    assert.equal(fs.readFileSync(path.join(other.project.dir, 'compositions/whole.tsx'), 'utf8'), kept);

    // its format changes in the same project; a frame rate past 120 is refused by the schema
    const squared = await (await requestOperation(scoped, 'set_format', { composition: 'fresh', format: 'square' })).json();
    assert.ok(squared.ok);
    assert.deepEqual([squared.result.composition, squared.result.meta?.width, squared.result.meta?.height], ['fresh', 1080, 1080]);
    const fast = await (await plain(scoped, 'set_format', { composition: 'fresh', fps: 500 })).json();
    assert.deepEqual([fast.ok, fast.error], [false, 'invalid input for set_format: fps must be <= 120']);

    // a composition of the first project is copied into the second, which the URL names; it needs project or bundle
    const copied = await (await requestOperation(scoped, 'import_item', { project: mine.id, kind: 'composition', name: 'teaser', as: 'copy' })).json();
    assert.ok(copied.ok && 'kind' in copied.result, JSON.stringify(copied));
    assert.ok(there(other, 'copy') && !there(ctx, 'copy'));
    const neither = await (await requestOperation(scoped, 'import_item', {})).json();
    assert.deepEqual(neither.ok ? null : neither.error, 'give project (an id from search kind project) or bundle (a .moga folder), one of them');
    const id = await (await plain(scoped, 'import_item', { project: 'nope', kind: 'composition', name: 'x' })).json();
    assert.deepEqual([id.ok, id.error], [false, 'invalid input for import_item: project must match pattern "^p[0-9a-f]{10}$"']);

    // deleting: a composition of the project in the URL
    const gone = await (await requestOperation(scoped, 'delete_composition', { name: 'fresh' })).json();
    assert.equal(gone.ok && gone.result.deleted, 'fresh');
    assert.ok(!there(other, 'fresh'));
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
  const ctx = createContext(filmProject());
  const srv = await listen(createHandler(ctx.project, { registry, ctx }));
  t.after(async () => {
    srv.close();
    await ctx.renderer.close();
  });
  const address = srv.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  for (const timeline of [undefined, 'layers', 'tracks'] as const) {
    const name = `made-${timeline ?? 'default'}`;
    const made = await (await requestOperation(base, 'new_composition', { name, timeline })).json();
    assert.ok(made.ok, JSON.stringify(made));
    const opened = await (await requestOperation(base, 'timeline_rows', { composition: name })).json();
    assert.ok(opened.ok, JSON.stringify(opened));
    assert.equal(opened.result.layout, timeline ?? 'layers');
    assert.deepEqual(
      opened.result.rows.map((r) => [r.id, r.clips]),
      timeline === 'tracks' ? [['v1', []]] : [],
    );
    const source = fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.tsx'), 'utf8');
    if (timeline === 'tracks') {
      assert.match(source, /timeline="tracks"/);
      assert.match(source, /<Track id="v1" \/>/);
    } else assert.doesNotMatch(source, /timeline=|<Track/);
  }
});
