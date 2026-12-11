// new_project, open_pack, export_project and reveal over HTTP and the Studio's Hono client: new and opened projects
// keep their public answers, exporting and revealing act on the project in the request URL, and refusals keep their
// messages and references.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { head } from '../ops/history.ts';
import { createContext } from '../ops/context.ts';
import { Project } from '../ops/project.ts';
import { tmpProject } from './helpers.ts';

test('new, opened, exported and revealed projects keep their answers through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  fs.writeFileSync(path.join(other.project.dir, 'moga.json'), JSON.stringify({ name: 'Other film' }));
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: createContext(other.project.dir) });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  const listed = async () => (await registry.run('list_projects', {}, ctx)) as { id: string; name: string }[];
  try {
    const heads = [head(ctx.project)?.id, head(other.project)?.id];

    // a new project, through each client, holds its main composition titled in its language
    const where = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-new-'));
    const made = await (await requestOperation(base, 'new_project', { name: '海边', lang: 'zh', dir: path.join(where, 'sea') })).json();
    assert.ok(made.ok);
    assert.deepEqual([made.result.name, made.result.dir, made.result.composition], ['海边', path.join(where, 'sea'), 'main']);
    const main = JSON.parse(fs.readFileSync(path.join(made.result.dir, 'compositions', 'main.json'), 'utf8'));
    assert.equal(main.meta.title, '主合成');
    assert.equal(head(new Project(made.result.dir))?.message, '新项目的主合成');
    const en = await (await plain(base, 'new_project', { name: 'Shore', dir: path.join(where, 'shore') })).json();
    assert.ok(en.ok);
    assert.equal(JSON.parse(fs.readFileSync(path.join(en.result.dir, 'compositions', 'main.json'), 'utf8')).meta.title, 'Main');
    assert.deepEqual(Object.keys(made.result).sort(), Object.keys(en.result).sort());
    assert.ok((await listed()).some((p) => p.id === made.result.id));

    // a packed project opens as a new one, named as asked, through both clients
    const packed = (await registry.run('pack_project', { to: where }, createContext(made.result.dir))) as { file: string };
    const data = fs.readFileSync(packed.file).toString('base64');
    const opened = await (await requestOperation(base, 'open_pack', { data, name: 'Sea copy' })).json();
    assert.ok(opened.ok);
    // name names the copy's folder; the project keeps the name its moga.json was packed with
    assert.deepEqual([path.basename(opened.result.dir), opened.result.name], ['Sea copy', '海边']);
    assert.notEqual(opened.result.id, made.result.id);
    assert.ok(fs.existsSync(path.join(opened.result.dir, 'compositions', 'main.json')));
    const again = await (await plain(base, 'open_pack', { data, name: 'Sea copy' })).json();
    assert.ok(again.ok);
    assert.equal(again.result.dir, `${opened.result.dir}-2`);

    // exporting copies the project in the request URL; without a folder it says how to give one
    const into = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-export-'));
    const exported = await (await requestOperation(scoped, 'export_project', { to: into })).json();
    assert.ok(exported.ok);
    assert.equal(exported.result.dir, path.join(into, 'Other film'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(exported.result.dir, 'moga.json'), 'utf8')).name, 'Other film');
    const nowhere = await (await requestOperation(scoped, 'export_project', {})).json();
    assert.ok(!nowhere.ok);
    assert.equal(nowhere.error, 'say where to (to), or add a folder to index in Settings first');
    assert.ok(nowhere.ref);

    // reveal resolves a path in the request URL's project; no file manager is started here (PATH is empty)
    fs.writeFileSync(path.join(other.project.dir, 'shown.txt'), 'x');
    const PATH = process.env.PATH;
    process.env.PATH = '';
    try {
      assert.deepEqual(await (await requestOperation(scoped, 'reveal', { path: 'shown.txt' })).json(), {
        ok: true,
        result: { path: path.join(other.project.dir, 'shown.txt') },
      });
    } finally {
      process.env.PATH = PATH;
    }
    const missing = await (await requestOperation(scoped, 'reveal', { path: 'gone.txt' })).json();
    assert.ok(!missing.ok);
    assert.equal(missing.error, `no such file: ${path.join(other.project.dir, 'gone.txt')}`);

    // invalid input is refused with a reference
    for (const [op, body] of [
      ['new_project', {}],
      ['new_project', { name: '' }],
      ['new_project', { name: 'a'.repeat(81) }],
      ['open_pack', { name: 'a'.repeat(81) }],
      ['open_pack', {}],
      ['export_project', { to: 3 }],
      ['reveal', {}],
      ['reveal', { path: '' }],
    ] as const) {
      const r = await plain(scoped, op, body);
      assert.equal(r.status, 400, `${op} ${JSON.stringify(body)}`);
      assert.ok((await r.json()).ref);
    }
    assert.deepEqual([head(ctx.project)?.id, head(other.project)?.id], heads);
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
