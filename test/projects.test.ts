// Projects: the list a person works from, kept in the MOGA home, so several can be open at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('open and make projects; the last opened comes first; a moved folder is marked missing', async () => {
  const a = await run('open_project', { dir: ctx.project.dir });
  const b = await run('new_project', { name: '第二个片子' });
  assert.ok(fs.existsSync(path.join(b.dir, 'moga.json')));
  let all = await run('list_projects', {});
  assert.deepEqual(
    all.map((p: any) => p.id),
    [b.id, a.id],
  );
  // the id is the folder's: opening it again keeps the id and moves it to the front
  assert.equal((await run('open_project', { dir: ctx.project.dir })).id, a.id);
  assert.equal((await run('list_projects', {}))[0].id, a.id);
  fs.rmSync(b.dir, { recursive: true });
  all = await run('list_projects', {});
  assert.equal(all.find((p: any) => p.id === b.id).missing, true);
  await assert.rejects(run('open_project', { dir: os.tmpdir() }), /not a MOGA project/);
});

test('one server serves every project at /p/<id>/, each with its own operations and stage', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const other = createContext(tmpProject());
  fs.writeFileSync(path.join(other.project.dir, 'moga.json'), JSON.stringify({ name: '另一个工程' }));
  const e = await run('open_project', { dir: other.project.dir });
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: createContext(other.project.dir) });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const main = await fetch(`${base}/api/ops/info`, { method: 'POST' }).then((r) => r.json());
    const p = await fetch(`${base}/p/${e.id}/api/ops/info`, { method: 'POST' }).then((r) => r.json());
    assert.notEqual(main.result.name, '另一个工程');
    assert.equal(p.result.name, '另一个工程');
    const stage = await fetch(`${base}/p/${e.id}/api/stage?composition=teaser`).then((r) => r.json());
    assert.ok(stage.doc.scenes.length);
    assert.equal((await fetch(`${base}/p/${e.id}/runtime/stage.html`)).status, 200);
  } finally {
    srv.close();
  }
});
