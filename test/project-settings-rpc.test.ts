// project_settings and rename_project over HTTP and the Studio's Hono client: settings address the project in the
// request URL, Home renames the project its card names, and neither makes a history entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { head } from '../ops/history.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

test('settings address the request project and Home renames the explicit id without a history entry', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  fs.writeFileSync(path.join(other.project.dir, 'moga.json'), JSON.stringify({ name: '另一个工程' }));
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: createContext(other.project.dir) });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  try {
    const heads = () => [head(ctx.project)?.id, head(other.project)?.id];
    const before = heads();
    const file = path.join(other.project.dir, 'moga.json');
    const saved = fs.readFileSync(file, 'utf8');
    const root = await (await requestOperation(base, 'project_settings', {})).json();
    const read = await (await requestOperation(scoped, 'project_settings', {})).json();
    assert.deepEqual(read, { ok: true, result: { name: '另一个工程', about: '', lang: other.project.sourceLang, dir: other.project.dir } });
    const plain = (op: string, body?: object) => fetch(scoped + '/api/ops/' + op, { method: 'POST', body: JSON.stringify(body) });
    assert.deepEqual(await (await plain('project_settings')).json(), read);
    assert.equal(fs.readFileSync(file, 'utf8'), saved);
    for (const [op, body] of [
      ['project_settings', { name: '   ' }],
      ['project_settings', { name: 'a'.repeat(81) }],
      ['project_settings', { about: 'a'.repeat(2001) }],
      ['rename_project', { name: 'missing id' }],
      ['rename_project', { id: 'bad', name: 'Film' }],
      ['rename_project', { id: e.id, name: '' }],
    ] as const) {
      const r = await plain(op, body);
      assert.equal(r.status, 400);
      assert.ok((await r.json()).ref);
    }
    assert.equal(fs.readFileSync(file, 'utf8'), saved);
    const changed = await (await requestOperation(scoped, 'project_settings', { about: '  About  ' })).json();
    assert.deepEqual(changed, { ok: true, result: { ...read.result, about: 'About' } });
    // The public rename accepts whitespace, then trims it. Settings rejects an empty trimmed name.
    const rename = await (await requestOperation(base, 'rename_project', { id: e.id, name: '   ' })).json();
    assert.ok(rename.ok);
    assert.deepEqual([rename.result.id, rename.result.name, rename.result.dir], [e.id, '', other.project.dir]);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...JSON.parse(saved), name: '', about: 'About' });
    assert.deepEqual(await (await requestOperation(base, 'project_settings', {})).json(), root);
    assert.deepEqual(heads(), before);
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
