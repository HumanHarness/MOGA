// hub_search, hub_items, hub_info, hub_hot_tags, market_preview, hub_favorites, hub_favorite and hub_unfavorite over
// HTTP and the Studio's Hono client, the calls the Marketplace, a package's page, the start screen's 发现项目 and ♡
// make: what this project has of a package follows the project in the request URL, favorites are the account's,
// refusals keep their messages, and input the schema does not take is refused before anything is sent. Against the
// Hub in this process.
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
const ANA = `mh_user_ana.${'0'.repeat(64)}`;
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', ANA);

const SCHEMA = { title: 'Score tile', type: 'object', properties: { value: { type: 'number', default: 1 } } };
/** A bundle of a composition and the component it shows, in project `dir`. */
function writeReel(dir: string) {
  const c = path.join(dir, 'components', 'score-tile');
  fs.mkdirSync(c, { recursive: true });
  fs.writeFileSync(path.join(c, 'component.js'), `export default class extends HTMLElement { renderAt(t, p) { this.textContent = 'S ' + p.value; } }\n`);
  fs.writeFileSync(path.join(c, 'schema.json'), JSON.stringify(SCHEMA));
  const reel = {
    version: 2,
    meta: { title: 'Score reel', width: 1920, height: 1080, fps: 30 },
    elements: [{ id: 'tile', type: 'component', start: 0, end: 3, props: { tag: 'score-tile', x: 960, y: 540, w: 400, h: 200 }, attrs: { value: 3 } }],
  };
  fs.writeFileSync(path.join(dir, 'compositions', 'score-reel.json'), JSON.stringify(reel));
}

test('the Marketplace searches, opens, previews and keeps favorites through HTTP and Hono', async () => {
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
    // MOGA publishes a bundle, listed at once
    writeReel(ctx.project.dir);
    process.env.MOGA_HUB_TOKEN = 'secret';
    await registry.run('hub_publish', { items: [{ kind: 'composition', name: 'score-reel' }], version: '1.0.0', name: 'score-reel', preview: false }, ctx);
    delete process.env.MOGA_HUB_TOKEN;

    // searching needs no sign-in; the project in the URL is the one marked as having it once it imported it
    const before = await (await requestOperation(scoped, 'hub_search', { query: 'score', kind: 'all', sort: 'new', limit: 5 })).json();
    assert.deepEqual(before.ok && before.result.packages.map((p) => [p.name, p.imported]), [['score-reel', undefined]]);
    await registry.run('hub_import', { name: 'score-reel' }, other);
    const found = await (await requestOperation(scoped, 'hub_search', { query: 'score', kind: 'all', sort: 'new', limit: 5 })).json();
    assert.ok(found.ok);
    assert.deepEqual(
      found.result.packages.map((p) => [p.name, p.imported?.version]),
      [['score-reel', '1.0.0']],
    );
    const elsewhere = await (await plain(base, 'hub_search', { query: 'score', kind: 'all' })).json();
    assert.deepEqual(
      elsewhere.result.packages.map((p: { name: string; imported?: unknown }) => [p.name, p.imported]),
      [['score-reel', undefined]],
    );
    const items = await (await requestOperation(scoped, 'hub_items', { query: 'score', kind: 'composition' })).json();
    assert.ok(items.ok);
    assert.deepEqual(
      items.result.items.map((i) => [i.name, i.import, i.imported]),
      [['score-reel', 'score-reel --items composition:score-reel', true]],
    );
    const notHere = await (await plain(base, 'hub_items', { query: 'score', kind: 'composition' })).json();
    assert.equal(notHere.result.items[0].imported, undefined);
    const info = await (await requestOperation(scoped, 'hub_info', { name: 'score-reel' })).json();
    assert.ok(info.ok);
    assert.deepEqual([info.result.versions.map((v) => v.version), info.result.imported?.version], [['1.0.0'], '1.0.0']);
    assert.ok(info.result.items?.some((i) => i.import === 'score-reel --items composition:score-reel'));
    const there = await (await requestOperation(base, 'hub_info', { name: 'score-reel' })).json();
    assert.equal(there.ok && there.result.imported, undefined);
    const hot = await (await requestOperation(base, 'hub_hot_tags', { kind: 'all', limit: 5 })).json();
    assert.ok(hot.ok && Array.isArray(hot.result.tags));
    assert.match(await refused(requestOperation(base, 'hub_info', { name: 'nowhere-pkg' })), /nowhere-pkg|no such package/);

    // a composition previewed before importing it: nothing comes into the project
    const had = ctx.project.list('compositions');
    const preview = await (await requestOperation(base, 'market_preview', { name: 'score-reel', item: 'composition:score-reel' })).json();
    assert.ok(preview.ok);
    assert.deepEqual([preview.result.kind, preview.result.doc.meta?.title], ['composition', 'Score reel']);
    assert.deepEqual(ctx.project.list('compositions'), had);
    assert.equal(
      await refused(requestOperation(base, 'market_preview', { name: 'score-reel', item: 'nope' })),
      'item is component:<tag> or composition:<name>, not "nope"',
    );

    // favorites are the account's
    assert.equal(await refused(requestOperation(base, 'hub_favorites', {})), 'favorites need an account: sign in first (hub_sign_in)');
    process.env.MOGA_HUB_TOKEN = ANA;
    const kept = await (await requestOperation(scoped, 'hub_favorite', { name: 'score-reel' })).json();
    assert.deepEqual(kept, { ok: true, result: { name: 'score-reel', favorited: true, favorites: 1 } });
    const listed = await (await plain(base, 'hub_favorites', {})).json();
    assert.deepEqual(
      listed.result.favorites.map((f: { name: string; available: boolean }) => [f.name, f.available]),
      [['score-reel', true]],
    );
    const dropped = await (await requestOperation(base, 'hub_unfavorite', { name: 'score-reel' })).json();
    assert.deepEqual(dropped, { ok: true, result: { name: 'score-reel', favorited: false, favorites: 0 } });

    // input the schema does not take
    assert.match(await refused(plain(base, 'hub_search', { sort: 'best' })), /sort/);
    assert.match(await refused(plain(base, 'hub_items', { kind: 'media', type: 'gif' })), /type/);
    assert.match(await refused(plain(base, 'hub_hot_tags', { limit: 51 })), /limit/);
    assert.match(await refused(plain(base, 'market_preview', { name: 'score-reel' })), /item/);
    assert.match(await refused(plain(base, 'hub_favorite', {})), /name/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
