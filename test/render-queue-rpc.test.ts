// pin, render, jobs and cancel over HTTP and the Studio's Hono client, the calls the Studio's export queue makes: pins
// are named and released in the project of the request URL, the job list and a job's refusals keep their messages, and
// a render asked with settings the schema does not take is refused before any page opens. A real render needs Chromium
// and ffmpeg: test/render-jobs.test.ts follows one in the render list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

test('the export queue pins, lists, refuses and cancels through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(jsonProject());
  const other = createContext(jsonProject());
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
    // a pin freezes the composition in the project the URL names, through each client, and is released once
    const pinned = await (await requestOperation(scoped, 'pin', { composition: 'teaser', lang: 'en' })).json();
    assert.ok(pinned.ok);
    assert.deepEqual(pinned.result, { pin: 'teaser@1.en' });
    const again = await (await plain(scoped, 'pin', { composition: 'teaser' })).json();
    assert.deepEqual(again, { ok: true, result: { pin: 'teaser@2' } });
    const mine = await (await requestOperation(base, 'pin', { composition: 'teaser' })).json();
    assert.deepEqual(mine.ok && mine.result, { pin: 'teaser@1' });
    const released = await (await requestOperation(scoped, 'pin', { composition: 'teaser@1.en', release: true })).json();
    assert.deepEqual(released.ok && released.result, { released: true });
    const twice = await (await plain(scoped, 'pin', { composition: 'teaser@1.en', release: true })).json();
    assert.deepEqual(twice, { ok: true, result: { released: false } });
    const nothing = await (await requestOperation(base, 'pin', { composition: 'nowhere' })).json();
    assert.ok(!nothing.ok);
    assert.match(nothing.error, /nowhere/);

    // no job has run: the list is empty, and a job that never was is refused by name, through both clients
    const listed = await (await requestOperation(base, 'jobs', {})).json();
    assert.deepEqual(listed, { ok: true, result: [] });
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
