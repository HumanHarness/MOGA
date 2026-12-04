// How MOGA Hub counts downloads (hub/counts.ts, docs/decisions/hub.md#popularity): once per IP, package and UTC day,
// the IP kept only as a salted hash for 2 days. Against the Worker in this process, as test/hub.test.ts runs it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dayOf, type Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, pending, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

function writeTile(dir: string, label: string) {
  const d = path.join(dir, 'components', 'price-tag');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'component.js'), `export default class extends HTMLElement {\n  renderAt() {\n    this.textContent = '${label}';\n  }\n}\n`);
  fs.writeFileSync(path.join(d, 'schema.json'), JSON.stringify({ title: 'Price tag', properties: {} }));
}

test('a download counts once per IP, package and UTC day; the IP is kept only as a salted hash, for 2 days', async () => {
  const ctx = createContext(tmpProject());
  writeTile(ctx.project.dir, 'once');
  const { hash } = await run(ctx, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'once-a-day', preview: false });
  const from = (ip: string) => fetch(`${base}/v1/blobs/${hash}`, { headers: { 'cf-connecting-ip': ip } }).then((r) => r.arrayBuffer());
  const counts = async () => {
    await Promise.all(pending);
    const p = await env.DB.prepare(`SELECT imports FROM packages WHERE name = 'once-a-day'`).first<{ imports: number }>();
    const { results } = await env.DB.prepare(`SELECT day, count FROM downloads WHERE name = 'once-a-day' ORDER BY day`).all<{ day: string; count: number }>();
    return { imports: p!.imports, days: Object.fromEntries(results.map((r) => [r.day, r.count])) };
  };
  const day0 = dayOf();
  await from('203.0.113.1');
  await from('203.0.113.1');
  assert.deepEqual(await counts(), { imports: 1, days: { [day0]: 1 } }, 'the same IP again the same day is not another download');
  await from('203.0.113.2');
  assert.deepEqual(await counts(), { imports: 2, days: { [day0]: 2 } }, 'another IP is');
  const kept = JSON.stringify((await env.DB.prepare(`SELECT * FROM download_visitors`).all()).results);
  assert.ok(!kept.includes('203.0.113'), 'no IP is kept as it is');

  const real = Date.now;
  try {
    Date.now = () => real() + 86_400_000;
    const day1 = dayOf();
    await from('203.0.113.1');
    assert.deepEqual(await counts(), { imports: 3, days: { [day0]: 2, [day1]: 1 } }, 'the same IP counts again the next day');
    const salts = async () => (await env.DB.prepare(`SELECT day FROM download_salts ORDER BY day`).all<{ day: string }>()).results.map((r) => r.day);
    assert.deepEqual(await salts(), [day0, day1], 'yesterday is kept');
    Date.now = () => real() + 3 * 86_400_000;
    await from('203.0.113.1');
    await Promise.all(pending);
    assert.deepEqual(await salts(), [dayOf()], 'older days go, salts and visitors with them');
    const old = await env.DB.prepare(`SELECT count(*) AS n FROM download_visitors WHERE day < ?`).bind(dayOf(1)).first<{ n: number }>();
    assert.equal(old!.n, 0);
  } finally {
    Date.now = real;
  }
});
