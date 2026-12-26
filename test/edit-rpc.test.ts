// edit_elements, nest_elements, rename, update_original and read_item over HTTP and the Studio's Hono
// client, the calls crop and trim, delete, precompose, rename, the copy note and document tabs make: each edits or reads
// the project of the request URL, answers what it changed, and keeps its refusals' words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

test('crop, delete, precompose, rename, write back and read through HTTP and Hono', async () => {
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
  const teaser = (c: typeof ctx) => fs.readFileSync(path.join(c.project.dir, 'compositions/teaser.tsx'), 'utf8');
  try {
    // an element is edited in the project the URL names, which answers it as it is now
    const before = teaser(ctx);
    const edited = await (
      await requestOperation(scoped, 'edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { opacity: 0.5 } }] })
    ).json();
    assert.ok(edited.ok);
    const [headline] = edited.result.elements;
    assert.equal(headline?.element, 'headline');
    assert.match(teaser(other), /opacity=\{0\.5\}/);
    assert.equal(teaser(ctx), before);
    const empty = await (await requestOperation(base, 'edit_elements', { composition: 'teaser' })).json();
    assert.deepEqual(empty.ok ? null : empty.error, 'give elements, align or distribute: elements: [{ element: "headline", props: { fontSize: 140 } }]');
    const order = await (await plain(base, 'edit_elements', { composition: 'teaser', elements: [{ element: 'headline', order: 'top' }] })).json();
    assert.deepEqual(
      [order.ok, order.error],
      [false, 'invalid input for edit_elements: elements.0.order must be one of "front", "forward", "backward", "back"'],
    );

    // precompose: a shape of a board moves into a new composition with an element showing it in its place
    const there = (c: typeof ctx, name: string) => fs.existsSync(path.join(c.project.dir, 'compositions', `${name}.tsx`));
    const shape = (id: string, start: number) => `<Rect id="${id}" x={100} y={100} w={100} h={100} fill="#ffffff" start={${start}} duration={2} />`;
    const board = await (
      await requestOperation(scoped, 'put_composition', {
        name: 'board',
        tsx: `export default (<Composition id="board" width={640} height={360} fps={30} duration={5}>${shape('dot', 1)}${shape('square', 0)}</Composition>);`,
      })
    ).json();
    assert.ok(board.ok, JSON.stringify(board));
    const nested = await (await requestOperation(scoped, 'nest_elements', { composition: 'board', elements: ['dot'], name: 'ending' })).json();
    assert.ok(nested.ok);
    assert.deepEqual(
      [nested.result.composition, nested.result.element, nested.result.nested, nested.result.moved],
      ['compositions/board.tsx', 'ending', 'compositions/ending.tsx', ['dot']],
    );
    assert.deepEqual([nested.result.start, nested.result.end], [1, 3]);
    assert.ok(there(other, 'ending') && !there(ctx, 'ending'));
    const none = await (await plain(base, 'nest_elements', { composition: 'teaser', elements: [], name: 'x' })).json();
    assert.deepEqual([none.ok, none.error], [false, 'invalid input for nest_elements: elements must NOT have fewer than 1 items']);

    // rename: the new composition and everything that shows it follow
    const renamed = await (await requestOperation(scoped, 'rename', { kind: 'composition', from: 'ending', to: 'finale' })).json();
    assert.ok(renamed.ok);
    assert.deepEqual([renamed.result.kind, renamed.result.from, renamed.result.to], ['composition', 'ending', 'finale']);
    assert.match(fs.readFileSync(path.join(other.project.dir, 'compositions/board.tsx'), 'utf8'), /finale\.tsx/);
    assert.ok(there(other, 'finale') && !there(other, 'ending'));
    const missing = await (await requestOperation(base, 'rename', { kind: 'composition', from: 'ending', to: 'finale' })).json();
    assert.deepEqual(missing.ok ? null : missing.error, 'composition "ending" not found. The compositions: teaser');
    const blank = await (await plain(scoped, 'rename', { kind: 'composition', from: 'finale', to: '' })).json();
    assert.deepEqual([blank.ok, blank.error], [false, 'invalid input for rename: to must NOT have fewer than 1 characters']);

    // a document tab reads a composition and an element of the project the URL names
    const source = await (await requestOperation(scoped, 'read_item', { kind: 'composition', name: 'finale' })).json();
    assert.ok(source.ok);
    assert.deepEqual([source.result.kind, source.result.format, source.result.language], ['composition', 'code', 'tsx']);
    assert.match(source.result.text, /id="dot"/);
    const element = await (await requestOperation(scoped, 'read_item', { kind: 'element', name: 'teaser#headline' })).json();
    assert.match(element.ok ? element.result.text : '', /opacity=\{0\.5\}/);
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
    assert.match(teaser(ctx), /opacity=\{0\.25\}/);
    const own = await (await requestOperation(base, 'update_original', { kind: 'composition', name: 'teaser' })).json();
    assert.deepEqual(own.ok ? null : own.error, '"teaser" was not copied from another project: there is no original to change');
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
