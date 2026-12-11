// cloud_save, cloud_pull, cloud_sync, cloud_sync_status and set_cloud_sync over HTTP and the Studio's Hono client, the
// calls the rail's cloud, Settings › 账号's switch and 新建工程 in the cloud make: a save, a pull and a status are the
// project's in the request URL, the switch is the computer's, refusals keep their messages, and input the schema does
// not take is refused before anything is sent. Against the Hub in this process (hub/local.ts).
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const hub = await serve(env);
process.env.MOGA_HUB_URL = hub.url;
after(() => hub.server.close());
const TOKEN = `mh_user_ana.${'0'.repeat(64)}`;
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', TOKEN);

test('the rail and Settings › 账号 save, pull, sync and switch auto sync through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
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
  const refused = async (r: Promise<{ json(): Promise<unknown> }>) => {
    const b = (await (await r).json()) as { ok: boolean; error?: string };
    assert.equal(b.ok, false);
    return b.error as string;
  };
  try {
    // signed out: the status says so, a sync does nothing, a pull is refused
    const out = await (await requestOperation(scoped, 'cloud_sync_status', {})).json();
    assert.ok(out.ok);
    assert.deepEqual(
      [out.result.signedIn, out.result.auto, out.result.project, out.result.last, out.result.liveSync],
      [false, false, null, null, { state: 'off' }],
    );
    assert.deepEqual(await (await requestOperation(scoped, 'cloud_sync', {})).json(), { ok: true, result: { state: 'signed-out' } });
    assert.match(await refused(plain(scoped, 'cloud_pull', {})), /sign in/);
    process.env.MOGA_HUB_TOKEN = TOKEN;

    // the switch is this computer's, whichever project asks
    assert.deepEqual(await (await requestOperation(scoped, 'set_cloud_sync', { auto: true })).json(), { ok: true, result: { auto: true } });
    assert.equal((await (await plain(base, 'cloud_sync_status', {})).json()).result.auto, true);
    assert.deepEqual(await (await plain(base, 'set_cloud_sync', { auto: false })).json(), { ok: true, result: { auto: false } });

    // a save and its status are the project's in the URL; the other project is not in the cloud
    const saved = await (await requestOperation(scoped, 'cloud_save', {})).json();
    assert.ok(saved.ok);
    assert.match(saved.result.project, /^pj/);
    assert.ok(saved.result.files > 0 && saved.result.uploaded > 0);
    const there = await (await requestOperation(scoped, 'cloud_sync_status', {})).json();
    assert.deepEqual(there.ok && [there.result.project, there.result.snapshot, there.result.signedIn], [saved.result.project, saved.result.snapshot, true]);
    const here = await (await requestOperation(base, 'cloud_sync_status', {})).json();
    assert.deepEqual(here.ok && here.result.project, null);
    assert.equal(await refused(requestOperation(base, 'cloud_pull', {})), 'this project is not in the cloud yet (cloud_save saves it)');

    // nothing new in the cloud: a pull says so and a sync is current, through each client
    assert.deepEqual(await (await requestOperation(scoped, 'cloud_pull', {})).json(), { ok: true, result: { current: true, snapshot: saved.result.snapshot } });
    // (the save's own bookkeeping may still be sent once, so the sync after a save is current or saved)
    const synced = await (await plain(scoped, 'cloud_sync', {})).json();
    assert.ok(['current', 'saved'].includes(synced.result.state));
    fs.writeFileSync(path.join(other.project.dir, 'notes.md'), 'more');
    const again = await (await requestOperation(scoped, 'cloud_sync', {})).json();
    assert.ok(again.ok && again.result.state === 'saved');
    assert.notEqual(again.result.snapshot, saved.result.snapshot);
    const last = await (await requestOperation(scoped, 'cloud_sync_status', {})).json();
    assert.deepEqual(last.ok && [last.result.last?.state, last.result.syncing], ['saved', false]);

    // input the schema does not take
    assert.match(await refused(plain(base, 'set_cloud_sync', { auto: 'yes' })), /auto/);
    assert.match(await refused(plain(scoped, 'cloud_save', { force: 1 })), /force/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
