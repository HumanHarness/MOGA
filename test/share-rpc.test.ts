// cloud_share_info, cloud_share, cloud_share_reset, cloud_unshare, share_open, copy_shared and share_feedback over
// HTTP and the Studio's Hono client, the calls the share dialog, a link's view bar and the feedback question make: a
// link is the project's in the request URL (or the cloud project named), opening and copying a link are the
// computer's, refusals keep their messages, and input the schema does not take is refused before anything is sent.
// Against the Hub in this process.
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, rooms, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
env.ROOMS = rooms(() => ({ rev: 0, at: null, files: {} }), env);
const hub = await serve(env);
process.env.MOGA_HUB_URL = hub.url;
after(() => hub.server.close());
const ANA = `mh_user_ana.${'0'.repeat(64)}`;
const BO = `mh_user_bo.${'1'.repeat(64)}`;
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', ANA);
await seedPerson(env, 'user_bo', 'Bo', null);
await seedSession(env, 'user_bo', BO);

test('the share dialog, a link and the feedback question make, open and copy links through HTTP and Hono', async () => {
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
    // the project in the URL is not in the cloud yet
    assert.equal(
      await refused(requestOperation(scoped, 'cloud_share_info', {})),
      'this project is not in the cloud yet: save it first (cloud_save); a link shows its cloud copy',
    );
    // signed out: a cloud project's link needs an account
    assert.equal(
      await refused(requestOperation(scoped, 'cloud_share_info', { id: 'pjsomewhere' })),
      'public links need an account: sign in first (hub_sign_in)',
    );
    process.env.MOGA_HUB_TOKEN = ANA;

    const saved = (await registry.run('cloud_save', {}, other)) as { project: string };
    const none = await (await requestOperation(scoped, 'cloud_share_info', {})).json();
    assert.deepEqual(none.ok && [none.result.project, none.result.shared, none.result.allowed], [saved.project, false, true]);

    // made with the chats, then renewed: the old token stops, what it shows stays
    const made = await (await requestOperation(scoped, 'cloud_share', { include: ['chats'], allow_copy: true })).json();
    assert.ok(made.ok && made.result.shared);
    assert.deepEqual(made.result.include, ['chats']);
    assert.match(made.result.url ?? '', /^https:\/\/app\.trymoga\.app\/s\/sh_/);
    const reset = await (await plain(scoped, 'cloud_share_reset', {})).json();
    assert.ok(reset.ok);
    assert.notEqual(reset.result.token, made.result.token);
    assert.deepEqual(reset.result.include, ['chats']);
    // the cloud project named, from the window of another project
    const named = await (await requestOperation(base, 'cloud_share_info', { id: saved.project })).json();
    assert.equal(named.ok && named.result.token, reset.result.token);

    // opened view-only on this computer, then copied into Bo's own cloud
    const opened = await (await requestOperation(base, 'share_open', { link: reset.result.url!, later: true })).json();
    assert.ok(opened.ok);
    assert.deepEqual([opened.result.view.project, opened.result.view.allow_copy, opened.result.own], [saved.project, true, false]);
    assert.ok(fs.existsSync(path.join(opened.result.dir, 'moga.json')));
    process.env.MOGA_HUB_TOKEN = BO;
    const copied = await (await requestOperation(base, 'copy_shared', { link: reset.result.token!, later: true })).json();
    assert.ok(copied.ok);
    assert.equal(copied.result.from, saved.project);
    assert.notEqual(copied.result.cloud, saved.project);
    assert.deepEqual(copied.result.include, ['chats']);
    process.env.MOGA_HUB_TOKEN = ANA;

    // stopped: the link no longer opens
    const stopped = await (await requestOperation(scoped, 'cloud_unshare', {})).json();
    assert.equal(stopped.ok && stopped.result.shared, false);
    assert.ok(!(await (await plain(base, 'share_open', { link: reset.result.token })).json()).ok);

    // feedback sharing is off until the person says yes: nothing is kept
    assert.deepEqual(await (await requestOperation(scoped, 'share_feedback', { id: 'fb1' })).json(), { ok: true, result: null });

    // input the schema does not take
    assert.match(await refused(plain(scoped, 'cloud_share', { include: ['secrets'] })), /include/);
    assert.match(await refused(plain(scoped, 'cloud_share', { allow_copy: 'yes' })), /allow_copy/);
    assert.match(await refused(plain(base, 'share_open', {})), /link/);
    assert.match(await refused(plain(base, 'copy_shared', { link: 'sh_x', name: 'n'.repeat(81) })), /name/);
    assert.match(await refused(plain(scoped, 'share_feedback', {})), /id/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
