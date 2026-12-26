// render, jobs and cancel over HTTP and the Studio's Hono client, the calls the Studio's export queue makes: the
// job list and a job's refusals keep their messages, and
// a render asked with settings the schema does not take is refused before any page opens. A real render needs Chromium
// and ffmpeg: test/render-jobs.test.ts follows one in the render list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

test('the export queue lists, refuses and cancels through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(filmProject());
  const other = createContext(filmProject());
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
    // no job has run: the list is empty, and a job that never was is refused by name, through both clients
    for (const at of [base, scoped]) {
      const listed = await (await requestOperation(at, 'jobs', {})).json();
      assert.deepEqual(listed, { ok: true, result: [] });
    }
    for (const call of [
      () => requestOperation(base, 'jobs', { job: 'render-9' }),
      () => plain(base, 'jobs', { id: 'render-9', cancel: true }),
      () => requestOperation(base, 'cancel', { job: 'render-9' }),
      () => plain(base, 'cancel', { id: 'render-9' }),
    ]) {
      const r = await (await call()).json();
      assert.deepEqual([r.ok, r.error], [false, 'job "render-9" not found']);
    }
    const unnamed = await (await requestOperation(base, 'cancel', {})).json();
    assert.ok(!unnamed.ok);
    assert.equal(unnamed.error, 'name the job to stop: cancel { job: "render-1" } (jobs lists them)');

    // a render with settings the schema refuses, or of no composition, starts no job
    const preset = await (await plain(base, 'render', { composition: 'teaser', background: true, encode: { preset: 'quick' } })).json();
    assert.ok(!preset.ok);
    assert.match(preset.error, /preset/);
    const missing = await (await requestOperation(base, 'render', { composition: 'nowhere', background: true })).json();
    assert.ok(!missing.ok);
    assert.match(missing.error, /nowhere/);
    assert.deepEqual(ctx.renderer.list(), []);
    assert.deepEqual(other.renderer.list(), []);
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
