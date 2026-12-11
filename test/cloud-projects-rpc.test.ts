// live_sync, live_sync_restore, live_sync_seen, live_sync_reconnect, cloud_projects, cloud_open, cloud_move and
// cloud_delete over HTTP and the Studio's Hono client, the calls the rail's cloud, the start screen's cloud projects and
// a project link make: live sync is the project's in the request URL, the list is the account's, refusals keep their
// messages, and input the schema does not take is refused before anything is sent. Against the Hub in this process.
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

test('the rail and the start screen list, open, move and delete cloud projects and steer live sync through HTTP and Hono', async () => {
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
    // signed out: the list says what it needs
    assert.match(await refused(requestOperation(base, 'cloud_projects', { space: 'all' })), /cloud projects needs an account/);
    process.env.MOGA_HUB_TOKEN = TOKEN;

    // a project not in the cloud: live sync is off, and turning it off again changes nothing
    assert.deepEqual(await (await requestOperation(scoped, 'live_sync', { on: false })).json(), { ok: true, result: { state: 'off' } });
    assert.deepEqual(await (await requestOperation(scoped, 'live_sync_reconnect', {})).json(), { ok: true, result: { state: 'off' } });
    assert.deepEqual(await (await plain(scoped, 'live_sync_restore', {})).json(), { ok: true, result: { files: [] } });
    assert.deepEqual(await (await requestOperation(scoped, 'live_sync_seen', {})).json(), { ok: true, result: { link: 'local' } });

    // saved, it is listed with the folder that holds it, through each client
    const saved = (await registry.run('cloud_save', {}, other)) as { project: string; snapshot: string };
    const listed = await (await requestOperation(base, 'cloud_projects', { space: 'all' })).json();
    assert.ok(listed.ok);
    const mine = listed.result.projects.find((p) => p.id === saved.project);
    assert.deepEqual([mine?.latest, mine?.dir && fs.realpathSync(mine.dir)], [saved.snapshot, fs.realpathSync(other.project.dir)]);
    assert.ok(listed.result.used > 0);
    const again = await (await plain(scoped, 'cloud_projects', {})).json();
    assert.ok(again.result.projects.some((p: { id: string }) => p.id === saved.project));
    // a cloud project is always live-synced: turning it off is refused with its reason
    assert.match(await refused(requestOperation(scoped, 'live_sync', { on: false })), /a cloud project is always live-synced/);

    // opened again on this computer as a new folder
    const opened = await (await requestOperation(base, 'cloud_open', { id: saved.project, name: 'second' })).json();
    assert.ok(opened.ok);
    assert.deepEqual([opened.result.cloud, opened.result.snapshot, opened.result.own], [saved.project, saved.snapshot, true]);
    assert.ok(fs.existsSync(path.join(opened.result.dir, 'moga.json')));
    assert.match(await refused(plain(base, 'cloud_open', { id: 'pjnowhere' })), /pjnowhere|no such project/);

    // moving needs a project in the cloud
    assert.equal(
      await refused(requestOperation(base, 'cloud_move', { space: 'user_ana' })),
      'this project is not in the cloud yet: save it first (cloud_save)',
    );
    // the project in the URL is the one moved: already in one's own space, the Hub says where it may go
    assert.equal(
      await refused(requestOperation(scoped, 'cloud_move', { space: 'user_ana' })),
      'space: the space to move it to (your id or an organization of yours)',
    );
    assert.ok(!(await (await plain(scoped, 'cloud_move', { space: 'org_nowhere' })).json()).ok);

    // deleted for good: gone from the list; a second delete is refused
    const gone = await (await requestOperation(scoped, 'cloud_delete', { id: saved.project })).json();
    assert.deepEqual(gone.ok && [gone.result.id, gone.result.deleted], [saved.project, true]);
    const left = await (await requestOperation(base, 'cloud_projects', { space: 'all' })).json();
    assert.ok(left.ok && !left.result.projects.some((p) => p.id === saved.project));
    assert.ok(!(await (await plain(base, 'cloud_delete', { id: saved.project })).json()).ok);

    // input the schema does not take
    assert.match(await refused(plain(scoped, 'live_sync', {})), /on/);
    assert.match(await refused(plain(scoped, 'live_sync', { on: true, room: 'x' })), /room/);
    assert.match(await refused(plain(base, 'cloud_move', {})), /space/);
    assert.match(await refused(plain(base, 'cloud_open', { id: saved.project, name: 'n'.repeat(81) })), /name/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
