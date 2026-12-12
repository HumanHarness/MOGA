// edit_elements, patch_composition, nest_elements, rename, update_original and read_item over HTTP and the Studio's Hono
// client, the calls crop and trim, delete, precompose, rename, the copy note and document tabs make: each edits or reads
// the project of the request URL, answers what it changed, and keeps its refusals' words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import type { Doc } from '../core/types.ts';

test('crop, delete, precompose, rename, write back and read through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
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
  const teaser = (c: typeof ctx) => JSON.stringify(c.project.get('compositions', 'teaser'));
  try {
    // an element is edited in the project the URL names, which answers it as it is now
    const before = teaser(ctx);
    const edited = await (
      await requestOperation(scoped, 'edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { opacity: 0.5 } }] })
    ).json();
    assert.ok(edited.ok);
    const [headline] = edited.result.elements;
    assert.ok(headline && 'path' in headline);
    assert.deepEqual([headline.element, headline.path, headline.props?.opacity], ['headline', '/elements/0/elements/1', 0.5]);
    assert.equal(teaser(ctx), before);
    const empty = await (await requestOperation(base, 'edit_elements', { composition: 'teaser' })).json();
    assert.deepEqual(empty.ok ? null : empty.error, 'give elements, align or distribute: elements: [{ element: "headline", props: { fontSize: 140 } }]');
    const order = await (await plain(base, 'edit_elements', { composition: 'teaser', elements: [{ element: 'headline', order: 'top' }] })).json();
    assert.deepEqual(
      [order.ok, order.error],
      [false, 'invalid input for edit_elements: elements.0.order must be one of "front", "forward", "backward", "back"'],
    );

    // picked elements leave in one patch, which answers the composition; a path to nothing is refused by name
    const patched = await (await requestOperation(scoped, 'patch_composition', { name: 'teaser', patch: [{ op: 'remove', path: '/elements/action' }] })).json();
    assert.ok(patched.ok);
    assert.deepEqual(
      patched.result.elements?.map((x) => x.id),
      ['intro', 'team', 'endcard'],
    );
    assert.equal(teaser(ctx), before);
    const nothing = await (await requestOperation(scoped, 'patch_composition', { name: 'teaser', patch: [{ op: 'remove', path: '/elements/action' }] })).json();
    assert.deepEqual(
      nothing.ok ? null : nothing.error,
      'patch path /elements/action does not exist: nothing at "action" under /elements (there: intro, team, endcard)',
    );
    const move = await (await plain(base, 'patch_composition', { name: 'teaser', patch: [{ op: 'move', path: '/elements/team' }] })).json();
    assert.deepEqual([move.ok, move.error], [false, 'invalid input for patch_composition: patch.0.op must be one of "add", "replace", "remove", "test"']);

    // precompose: a shape of a board moves into a new composition with an element showing it in its place
    const board = await (await requestOperation(scoped, 'new_composition', { name: 'board', width: 640, height: 360 })).json();
    assert.ok(board.ok);
    const shape = (id: string, start: number) => ({ id, type: 'shape', start, end: start + 2, props: { w: 100, h: 100, fill: '#ffffff' } });
    const added = await (
      await requestOperation(scoped, 'patch_composition', {
        name: 'board',
        patch: [
          { op: 'add', path: '/elements/-', value: shape('dot', 1) },
          { op: 'add', path: '/elements/-', value: shape('square', 0) },
        ],
      })
    ).json();
    assert.ok(added.ok);
    const nested = await (await requestOperation(scoped, 'nest_elements', { composition: 'board', elements: ['dot'], name: 'ending' })).json();
    assert.ok(nested.ok);
    assert.deepEqual([nested.result.composition, nested.result.element, nested.result.nested, nested.result.moved], ['board', 'ending', 'ending', ['dot']]);
    assert.deepEqual([nested.result.start, nested.result.end], [1, 3]);
    assert.ok(other.project.list('compositions').includes('ending'));
    assert.ok(!ctx.project.list('compositions').includes('ending'));
    const grouped = await (await requestOperation(base, 'nest_elements', { composition: 'teaser', elements: ['sub'], name: 'x' })).json();
    assert.deepEqual(
      grouped.ok ? null : grouped.error,
      '"sub" is inside a group of teaser: only its own elements can be nested (move it out of the group first)',
    );
    const none = await (await plain(base, 'nest_elements', { composition: 'teaser', elements: [], name: 'x' })).json();
    assert.deepEqual([none.ok, none.error], [false, 'invalid input for nest_elements: elements must NOT have fewer than 1 items']);

    // rename: the new composition and everything that shows it follow
    const renamed = await (await requestOperation(scoped, 'rename', { kind: 'composition', from: 'ending', to: 'finale' })).json();
    assert.ok(renamed.ok);
    assert.deepEqual([renamed.result.kind, renamed.result.from, renamed.result.to], ['composition', 'ending', 'finale']);
    assert.ok(renamed.result.updated.includes('composition:board'), renamed.result.updated.join());
    const shown = other.project.get('compositions', 'board') as Doc;
    assert.ok(JSON.stringify(shown.elements).includes('"finale"'), JSON.stringify(shown.elements));
    const missing = await (await requestOperation(base, 'rename', { kind: 'composition', from: 'ending', to: 'finale' })).json();
    assert.deepEqual(missing.ok ? null : missing.error, 'composition "ending" not found. The compositions: teaser, teaser-slash');
    const blank = await (await plain(scoped, 'rename', { kind: 'composition', from: 'finale', to: '' })).json();
    assert.deepEqual([blank.ok, blank.error], [false, 'invalid input for rename: to must NOT have fewer than 1 characters']);

    // a document tab reads a composition and an element of the project the URL names
    const source = await (await requestOperation(scoped, 'read_item', { kind: 'composition', name: 'finale' })).json();
    assert.ok(source.ok);
    assert.deepEqual([source.result.kind, source.result.format, source.result.language], ['composition', 'code', 'json']);
    assert.ok(JSON.parse(source.result.text).elements.some((x: { id: string }) => x.id === 'dot'));
    const element = await (await requestOperation(scoped, 'read_item', { kind: 'element', name: 'teaser#headline' })).json();
    assert.equal(element.ok && JSON.parse(element.result.text).props.opacity, 0.5);
    const kind = await (await plain(base, 'read_item', { kind: 'thing', name: 'x' })).json();
    assert.deepEqual(
      [kind.ok, kind.error],
      [false, 'invalid input for read_item: kind must be one of "rule", "skill", "code", "component", "element", "composition"'],
    );
    const skill = await (await requestOperation(base, 'read_item', { kind: 'skill', name: 'nope' })).json();
    assert.deepEqual(skill.ok ? null : skill.error, 'no skill "nope"');

    // a copy of the first project's teaser, in the second, is written back over its original
    const copied = await (await requestOperation(scoped, 'import_item', { project: mine.id, kind: 'composition', name: 'teaser', as: 'teaser-copy' })).json();
    assert.ok(copied.ok);
    const ours = await (
      await requestOperation(scoped, 'edit_elements', { composition: 'teaser-copy', elements: [{ element: 'headline', props: { opacity: 0.25 } }] })
    ).json();
    assert.ok(ours.ok);
    const wrote = await (await requestOperation(scoped, 'update_original', { kind: 'composition', name: 'teaser-copy' })).json();
    assert.ok(wrote.ok);
    assert.deepEqual([wrote.result.project, wrote.result.name], [mine.id, 'teaser']);
    assert.equal(typeof wrote.result.version, 'string');
    assert.match(teaser(ctx), /"opacity":0.25/);
    const own = await (await requestOperation(base, 'update_original', { kind: 'composition', name: 'teaser' })).json();
    assert.deepEqual(own.ok ? null : own.error, '"teaser" was not copied from another project: there is no original to change');
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
