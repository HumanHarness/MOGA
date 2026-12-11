// cloud_render, cloud_renders, cloud_render_link, cloud_render_delete, usage and list_prices over HTTP and the Studio's
// Hono client, the calls the exports panel's 上传到云端, the Home's 云端成品 and Settings › 用量 make: a video sent is the
// project's in the request URL and the person's own press, the list, links and deletes are the account's, usage and
// prices are the computer's, refusals keep their messages, and input the schema does not take is refused before
// anything is sent. Against the Hub in this process.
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
import { recordUsage } from '../ops/usage.ts';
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

test('the exports panel, the Home and Settings send, list, link and delete cloud renders and read usage through HTTP and Hono', async () => {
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
  fs.mkdirSync(path.join(other.project.dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(other.project.dir, 'out', 'intro.mp4'), new Uint8Array(4096).fill(7));
  try {
    // signed out: cloud renders need an account
    assert.equal(await refused(requestOperation(base, 'cloud_renders', {})), 'cloud renders need an account: sign in first (hub_sign_in)');
    process.env.MOGA_HUB_TOKEN = TOKEN;

    // the video is the project's in the URL: the open project has none
    assert.equal(await refused(requestOperation(base, 'cloud_render', { file: 'out/intro.mp4' })), 'no such file: out/intro.mp4');
    const sent = await (await requestOperation(scoped, 'cloud_render', { file: 'out/intro.mp4', composition: 'teaser' })).json();
    assert.ok(sent.ok);
    assert.deepEqual([sent.result.state, sent.result.by, sent.result.composition, sent.result.size], ['ready', 'person', 'teaser', 4096]);
    assert.match(sent.result.url, /^http/);

    // listed, linked and deleted from any window
    const listed = await (await plain(base, 'cloud_renders', {})).json();
    assert.deepEqual(
      listed.result.renders.map((r: { id: string }) => r.id),
      [sent.result.id],
    );
    const link = await (await requestOperation(base, 'cloud_render_link', { id: sent.result.id, hours: 1 })).json();
    assert.ok(link.ok && link.result.url.startsWith('http') && Date.parse(link.result.expires) > Date.now());
    const gone = await (await requestOperation(scoped, 'cloud_render_delete', { id: sent.result.id })).json();
    assert.deepEqual(gone.ok && [gone.result.id, gone.result.deleted], [sent.result.id, true]);
    const left = await (await requestOperation(base, 'cloud_renders', {})).json();
    assert.deepEqual(left.ok && left.result.renders, []);

    // usage and prices are the computer's: the same through either project
    recordUsage({
      engine: 'pi',
      purpose: 'chat',
      billing: 'key',
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      input: 1000,
      output: 200,
      cacheRead: 0,
      cacheWrite: 0,
    });
    const used = await (await requestOperation(base, 'usage', { period: 'today', recent: 10 })).json();
    assert.ok(used.ok);
    assert.deepEqual([used.result.period, used.result.totals.calls, used.result.recent.length], ['today', 1, 1]);
    const again = await (await plain(scoped, 'usage', { period: 'today' })).json();
    assert.equal(again.result.totals.calls, 1);
    const prices = await (await requestOperation(scoped, 'list_prices', {})).json();
    assert.ok(prices.ok && prices.result.prices.length > 0 && typeof prices.result.asOf === 'string');

    // input the schema does not take
    assert.match(await refused(plain(base, 'usage', { period: '1y' })), /period/);
    assert.match(await refused(plain(base, 'usage', { recent: 500 })), /recent/);
    assert.match(await refused(plain(base, 'cloud_render_link', { id: 'x', hours: 0 })), /hours/);
    assert.match(await refused(plain(base, 'cloud_render_delete', {})), /id/);
    assert.match(await refused(plain(scoped, 'cloud_render', {})), /file/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
