// Free keeps at most 3 cloud projects (hub/plans.ts projectsOf, docs/decisions/hub.md#project-limit): a new one past
// the limit is refused with the numbers the Studio needs to offer the plan; those kept from before stay and save as
// before; deleting one or paying makes room. Against the Worker in this process, with a stand-in for the rooms.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { session } from '../hub/space.ts';
import { personPlan } from '../hub/plans.ts';

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
  ROOMS: {
    idFromName: (name: string) => name,
    get: () => ({ fetch: async () => new Response('{}', { headers: { 'content-type': 'application/json' } }) }),
  },
};
const { server, url } = await serve(env);
after(() => server.close());

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
type Call = (path: string, init?: { method?: string; body?: unknown; raw?: Uint8Array }) => Promise<{ status: number; body: any }>;
const caller =
  (token: string): Call =>
  async (path, init = {}) => {
    const r = await fetch(`${url}${path}`, {
      method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${token}` },
      body: (init.raw as BodyInit | undefined) ?? (init.body ? JSON.stringify(init.body) : undefined),
    });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  };
async function person(id: string) {
  await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES (?, ?, '', '')`).bind(id, id).run();
  const token = tokenOf(id);
  await session(env, id, 'login', createHash('sha256').update(token).digest('hex'));
  return caller(token);
}
const ana = await person('user_ana');
const moga = caller('secret');
const make = (as: Call, name: string) => as('/v1/projects', { body: { name } });

async function save(as: Call, id: string) {
  const b = new TextEncoder().encode(`{"id":"${id}"}`);
  const h = `sha256-${createHash('sha256').update(b).digest('hex')}`;
  await as(`/v1/chunks/${h}`, { method: 'PUT', raw: b });
  const manifest = { format: 1, name: 'p', files: { 'moga.json': { size: b.length, sha256: h, chunks: [h] } } };
  return as(`/v1/projects/${id}/snapshots`, { body: { manifest, force: true } });
}

test('each plan says how many cloud projects it keeps: Free 3, the paid plans no limit', () => {
  assert.equal(personPlan(null).projects, 3);
  assert.equal(personPlan({ plan: 'plus', until: null, trial: null, grants: [] }).projects, null);
  assert.equal(personPlan({ plan: 'studio', until: null, trial: null, grants: [] }).projects, null);
});

test('Free makes no fourth cloud project; those kept from a trial stay and save; deleting or paying makes room', async () => {
  // on the Plus trial: no limit
  const ids: string[] = [];
  for (const n of ['a', 'b', 'c', 'd', 'e']) {
    const r = await make(ana, n);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    ids.push(r.body.id);
  }
  assert.equal((await ana('/v1/me/projects')).body.max_projects, null);

  // the trial ends: the five stay, and still save; a sixth is refused with the numbers
  await moga('/v1/admin/plans/user_ana', { method: 'PUT', body: { plan: 'free', trial: null } });
  const mine = (await ana('/v1/me/projects')).body;
  assert.deepEqual([mine.projects.length, mine.max_projects, mine.counted], [5, 3, 5]);
  assert.equal((await save(ana, ids[0]!)).status, 201, 'a project kept from before still saves');
  const refused = await make(ana, 'f');
  assert.equal(refused.status, 403);
  assert.deepEqual([refused.body.limit, refused.body.projects, refused.body.max], ['projects', 5, 3]);
  assert.match(refused.body.error, /at most 3 cloud projects/);
  assert.equal((await ana('/v1/me/projects')).body.projects.length, 5, 'nothing was made');

  // down to 2, one more fits, then the limit holds again
  for (const id of ids.slice(0, 3)) assert.equal((await ana(`/v1/projects/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await make(ana, 'g')).status, 201);
  assert.equal((await make(ana, 'h')).status, 403);

  // paying lifts it
  await moga('/v1/admin/plans/user_ana', { method: 'PUT', body: { plan: 'plus', until: null } });
  assert.equal((await make(ana, 'h')).status, 201);
  assert.equal((await moga('/v1/projects', { body: { name: 'MOGA has no limit' } })).status, 201);
});
