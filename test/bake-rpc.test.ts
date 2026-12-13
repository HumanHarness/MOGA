// bake_status and bake over HTTP and the Studio's Hono client, the calls the preview's baking makes: each reads the
// project of the request URL, answers the seconds it has and those baked, and keeps its refusals' words. Nothing is
// baked here (that needs a renderer: test/bake-sparse.test.ts), only what is asked of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

test('the preview asks what is baked, and a bake it cannot do is refused, through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  other.project.put('compositions', 'only-here', { version: 2, meta: { width: 320, height: 180, fps: 30, duration: 2.5 }, elements: [] });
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
    // a composition only the second project has is read through its URL: three seconds, none baked yet
    const status = await (await requestOperation(scoped, 'bake_status', { composition: 'only-here', keys: true, framePreview: false })).json();
    assert.deepEqual(status.ok ? [status.result.seconds, status.result.baked] : status.error, [3, []]);
    const elsewhere = await (await plain(base, 'bake_status', { composition: 'only-here', framePreview: false })).json();
    assert.equal(elsewhere.ok, false);
    assert.match(elsewhere.error, /only-here/);

    // an inline composition the film does not have, and a blur the preview does not draw, are refused by name
    const group = await (await requestOperation(scoped, 'bake_status', { composition: 'only-here', group: 'nope', framePreview: false })).json();
    assert.deepEqual(group.ok ? null : group.error, 'Unknown inline composition: nope');
    const motion = await (await plain(scoped, 'bake_status', { composition: 'only-here', motion: 'blurry' })).json();
    assert.deepEqual([motion.ok, motion.error], [false, 'invalid input for bake_status: motion must be one of "full", "fast", "off"']);

    // one frame of the lossless preview is not something a segment bake can do
    const frame = await (await requestOperation(scoped, 'bake', { composition: 'only-here', frame: 3, framePreview: false })).json();
    assert.deepEqual(frame.ok ? null : frame.error, 'This server does not support individual preview frames');
    const keep = await (await plain(scoped, 'bake', { composition: 'only-here', keep: 0.1 })).json();
    assert.deepEqual([keep.ok, keep.error], [false, 'invalid input for bake: keep must be >= 0.25']);
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
