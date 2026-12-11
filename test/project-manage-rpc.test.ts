// duplicate_project, move_project, forget_project and delete_project over HTTP and the Studio's Hono client: each acts
// on the project its id names, whichever project the request URL is in, keeps its public answers and refusals, and makes
// no history entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { head } from '../ops/history.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

test('Home project management addresses the explicit id through HTTP and Hono without a history entry', async () => {
  const { createHandler, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const srv = await listen(createHandler(ctx.project, { registry, ctx }));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const plain = (op: string, body?: object) => fetch(`${base}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  const listed = async (id: string) => (await run('list_projects', {})).some((p: { id: string }) => p.id === id);
  try {
    const self = await run('open_project', { dir: ctx.project.dir });
    const heads = () => head(ctx.project)?.id;
    const before = heads();
    const a = await run('new_project', { name: 'Harbor' });

    // a copy through each client, the second of the same name in a folder of its own
    const c1 = await (await requestOperation(base, 'duplicate_project', { id: a.id, name: '  Harbor copy  ' })).json();
    assert.ok(c1.ok);
    const c2 = await (await plain('duplicate_project', { id: a.id, name: 'Harbor copy' })).json();
    assert.ok(c2.ok);
    assert.equal(c1.result.name, 'Harbor copy');
    assert.equal(path.dirname(c1.result.dir), path.dirname(a.dir));
    assert.equal(c2.result.dir, `${c1.result.dir}-2`);
    assert.deepEqual(Object.keys(c1.result).sort(), Object.keys(c2.result).sort());

    // moved into another folder: a new id with was, still listed, its folder moved whole
    const into = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-move-'));
    const moved = await (await requestOperation(base, 'move_project', { id: c2.result.id, folder: into, close: true })).json();
    assert.ok(moved.ok);
    assert.equal(moved.result.was, c2.result.id);
    assert.equal(path.dirname(moved.result.dir), into);
    assert.ok(!fs.existsSync(c2.result.dir) && fs.existsSync(path.join(moved.result.dir, 'moga.json')));
    assert.ok(await listed(moved.result.id));

    // off the list, its folder kept
    assert.deepEqual(await (await requestOperation(base, 'forget_project', { id: moved.result.id, close: true })).json(), {
      ok: true,
      result: { id: moved.result.id },
    });
    assert.ok(!(await listed(moved.result.id)) && fs.existsSync(path.join(moved.result.dir, 'moga.json')));

    // deleted for good through Hono; the project this request runs in is refused through both clients
    const gone = await (await requestOperation(base, 'delete_project', { id: c1.result.id, trash: false, close: true })).json();
    assert.ok(gone.ok);
    assert.deepEqual([gone.result.id, gone.result.trashed], [c1.result.id, false]);
    assert.ok(!fs.existsSync(c1.result.dir) && !(await listed(c1.result.id)));
    const hono = await (await requestOperation(base, 'delete_project', { id: self.id, trash: false })).json();
    const r = await plain('delete_project', { id: self.id, trash: false });
    assert.equal(r.status, 400);
    for (const body of [hono, await r.json()]) {
      assert.ok(!body.ok);
      assert.match(body.error, /this project is open/);
      assert.ok(body.ref);
    }
    assert.ok(fs.existsSync(path.join(ctx.project.dir, 'compositions')));

    // invalid input is refused with a reference before anything moves
    for (const [op, body] of [
      ['duplicate_project', { id: a.id }],
      ['duplicate_project', { id: a.id, name: '' }],
      ['move_project', { id: a.id }],
      ['move_project', { id: 'bad', folder: into }],
      ['forget_project', {}],
      ['delete_project', { id: a.id, trash: 'no' }],
      ['delete_project', { id: 'p0000000000' }],
    ] as const) {
      const r = await plain(op, body);
      assert.equal(r.status, 400, `${op} ${JSON.stringify(body)}`);
      assert.ok((await r.json()).ref);
    }
    assert.ok(fs.existsSync(path.join(a.dir, 'moga.json')) && (await listed(a.id)));
    assert.equal(heads(), before);
  } finally {
    srv.close();
    await ctx.renderer.close();
  }
});
