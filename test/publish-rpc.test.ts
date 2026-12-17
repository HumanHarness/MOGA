// package_tags, folder_bundle, hub_publish, hub_import and hub_outdated over HTTP and the Studio's Hono client, the
// calls the publish dialog, a market card's 导入 and the newer-version notice make: each reads, packs or imports the
// project in the request URL, refusals keep their messages, and input the schema does not take is refused before
// anything is sent. Against the Hub in this process.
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

test('publishing, importing and newer versions go through HTTP and Hono to the project in the URL', async () => {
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
  const picked = [{ kind: 'composition' as const, name: 'score-reel' }];
  try {
    // the reel is the other project's: what a bundle of it holds is read there, not here
    writeReel(other.project.dir);
    const bundle = await (await requestOperation(scoped, 'folder_bundle', { items: picked })).json();
    assert.ok(bundle.ok);
    assert.deepEqual(bundle.result.items.map((i) => `${i.kind}:${i.name}`).sort(), ['component:score-tile', 'composition:score-reel']);
    const tags = await (await requestOperation(scoped, 'package_tags', { tag: 'score-tile' })).json();
    assert.ok(tags.ok && Array.isArray(tags.result.tags));
    assert.equal(await refused(requestOperation(base, 'package_tags', {})), 'give tag (a component), folder, items or whole_project: true');

    // publishing needs an account; with one, the project in the URL is packed and sent
    assert.equal(
      await refused(requestOperation(scoped, 'hub_publish', { items: picked, version: '1.0.0', name: 'score-reel', preview: false })),
      'publishing needs an account: sign in first (hub_sign_in)',
    );
    process.env.MOGA_HUB_TOKEN = 'secret';
    assert.equal(
      await refused(requestOperation(scoped, 'hub_publish', { version: '1.0.0' })),
      'give element (a layer), tag (a component), folder or items (a bundle), media: true with folder or files, or whole_project: true, one of them',
    );
    const sent = await (await requestOperation(scoped, 'hub_publish', { items: picked, version: '1.0.0', name: 'score-reel', preview: false })).json();
    assert.ok(sent.ok);
    assert.deepEqual([sent.result.name, sent.result.version], ['score-reel', '1.0.0']);
    delete process.env.MOGA_HUB_TOKEN;

    // imported into this project (no project in the URL), never into the other
    const untouched = fs.readFileSync(path.join(other.project.dir, 'moga.json'), 'utf8');
    const got = await (await requestOperation(base, 'hub_import', { name: 'score-reel' })).json();
    assert.ok(got.ok && 'added' in got.result);
    assert.deepEqual([got.result.name, got.result.version], ['score-reel', '1.0.0']);
    assert.ok(ctx.project.list('compositions').some((c) => c.includes('score-reel')));
    assert.equal(fs.readFileSync(path.join(other.project.dir, 'moga.json'), 'utf8'), untouched);
    assert.match(await refused(requestOperation(base, 'hub_import', { name: 'nowhere-pkg' })), /nowhere-pkg|no such package/);

    // a newer version is said of the project that has the older one
    process.env.MOGA_HUB_TOKEN = 'secret';
    await registry.run('hub_publish', { items: picked, version: '1.0.1', name: 'score-reel', preview: false }, other);
    delete process.env.MOGA_HUB_TOKEN;
    const old = await (await requestOperation(base, 'hub_outdated', {})).json();
    assert.ok(old.ok);
    assert.deepEqual(
      old.result.map((o) => [o.name, o.version, o.latest]),
      [['score-reel', '1.0.0', '1.0.1']],
    );
    const there = await (await requestOperation(scoped, 'hub_outdated', {})).json();
    assert.deepEqual(there, { ok: true, result: [] });
    const itself = await (await requestOperation(base, 'hub_outdated', { project: true })).json();
    assert.deepEqual(itself, { ok: true, result: [] });

    // input the schema does not take
    assert.match(await refused(plain(base, 'hub_import', {})), /name/);
    assert.match(await refused(plain(base, 'hub_publish', { tag: 'score-tile' })), /version/);
    assert.match(await refused(plain(base, 'hub_publish', { tag: 'score-tile', version: '1.0.0', license: 'proprietary' })), /license/);
    assert.match(await refused(plain(base, 'folder_bundle', { items: [] })), /items/);
    assert.match(await refused(plain(base, 'hub_outdated', { project: 'yes' })), /project/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
