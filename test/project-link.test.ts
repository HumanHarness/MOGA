// A project folder's link to the cloud (ops/project-link.ts, docs/decisions/sync.md#project-link): one table, and the
// states no file says (leaving, left) kept across restarts. Run against the local Hub, as project-delete.test.ts.
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { listAsk } from '../hub/space.ts';
import { metaOf } from '../hub/room-meta.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { keptLink, LEAVING_STALE_MS, markUnmade, moveLink, PROJECT_LINK, unmade } from '../ops/project-link.ts';
import { hubCall } from '../ops/hub.ts';
import { deleteUnmade, host, keepLive, linkState, leftCloud, liveDirs, liveSyncStatus, leaveCloud, readOnlyWhy } from '../ops/live-sync.ts';
import { unbind } from '../ops/cloud.ts';
import { idOf } from '../ops/projects.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const token = 'mh_user_lin.0000000000000000000000000000000000000000000000000000000000000000';
await seedPerson(env, 'user_lin', 'Lin', null);
await seedSession(env, 'user_lin', token);
// on Plus: these tests make more cloud projects than Free keeps (hub/plans.ts projectsOf)
await fetch(`${url}/v1/admin/plans/user_lin`, {
  method: 'PUT',
  headers: { authorization: 'Bearer secret' },
  body: JSON.stringify({ plan: 'plus', until: null }),
});
process.env.MOGA_HUB_TOKEN = token;
const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const linksFile = () => path.join(process.env.MOGA_HOME!, 'sync', 'links.json');

test('a folder moves only as the table says', () => {
  const dir = tmpProject();
  assert.throws(() => moveLink(dir, 'local', 'live'), /project link .*cannot go from local to live/, 'never live without joining');
  assert.throws(() => moveLink(dir, 'left', 'live'), /cannot go from left to live/, 'a deleted room is never joined again');
  assert.throws(() => moveLink(dir, 'leaving', 'left'), /cannot go from leaving to left/);
  assert.deepEqual(PROJECT_LINK.leaving, ['local', 'live'], 'a deletion ends local, or live as it was');
});

test('turning sync on goes local, joining, live; a failed save leaves it local', async () => {
  const dir = tmpProject();
  assert.equal(linkState(dir), 'local');
  process.env.MOGA_HUB_URL = 'http://127.0.0.1:9';
  await assert.rejects(run(dir, 'live_sync', { on: true, fresh: true }));
  process.env.MOGA_HUB_URL = url;
  assert.equal(linkState(dir), 'local', 'joining went back to local');
  await run(dir, 'live_sync', { on: true, fresh: true });
  assert.equal(linkState(dir), 'live');
});

test('a folder told its cloud project was deleted stays left after a restart, says so once, then is local', async () => {
  const dir = tmpProject();
  const { room } = await run(dir, 'live_sync', { on: true, fresh: true });
  leftCloud(dir, room);
  assert.equal(linkState(dir), 'left');
  // a restart: nothing in memory, only what the MOGA home keeps
  const kept = JSON.parse(fs.readFileSync(linksFile(), 'utf8'));
  assert.equal(kept[idOf(dir)].state, 'left');
  const s = liveSyncStatus(dir) as { state: string; deleted?: string };
  assert.equal(s.state, 'off');
  assert.ok(s.deleted, 'the app says it was deleted');
  assert.deepEqual(await run(dir, 'live_sync_seen'), { link: 'local' });
  assert.equal((liveSyncStatus(dir) as { deleted?: string }).deleted, undefined, 'said once');
  assert.equal(keptLink(dir), undefined);
});

test('a viewer whose link’s project was deleted is a project of its own', () => {
  const dir = tmpProject();
  const f = path.join(dir, 'moga.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), view: { project: 'pjviewed0000', token: 'x' } }));
  assert.equal(linkState(dir), 'viewing');
  leftCloud(dir, 'pjviewed0000');
  assert.equal(linkState(dir), 'left');
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).view, undefined, 'it follows the link no more');
});

test('deleting from here: leaving while the Hub deletes, local after; refused, live again', async () => {
  const dir = tmpProject();
  const { room } = await run(dir, 'live_sync', { on: true, fresh: true });
  await assert.rejects(
    leaveCloud(room, [dir], async () => {
      assert.equal(linkState(dir), 'leaving', 'kept as leaving while the Hub works');
      throw new Error('the Hub said no');
    }),
    /the Hub said no/,
  );
  assert.equal(linkState(dir), 'live');
  await run(dir, 'cloud_delete', { id: room });
  assert.equal(linkState(dir), 'local');
  assert.equal(liveSyncStatus(dir).state, 'off');
});

test('a folder cut off while leaving is live again, so deleting again carries it on', async () => {
  const dir = tmpProject();
  const { room } = await run(dir, 'live_sync', { on: true, fresh: true });
  moveLink(dir, 'live', 'leaving', room);
  assert.equal(linkState(dir), 'leaving', 'a deletion may still be under way');
  const k = JSON.parse(fs.readFileSync(linksFile(), 'utf8'));
  k[idOf(dir)].at = new Date(Date.now() - LEAVING_STALE_MS - 1000).toISOString();
  fs.writeFileSync(linksFile(), JSON.stringify(k));
  assert.equal(linkState(dir), 'live');
  await assert.rejects(run(dir, 'live_sync', { on: false }), /always live-synced/);
});

/** Fails the requests whose path matches `when` (the Hub away at that moment), the rest go through. */
function cut(when: RegExp) {
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string | URL | Request, i?: RequestInit) =>
    when.test(String(u instanceof Request ? u.url : u)) && (i?.method ?? 'GET') !== 'GET'
      ? Promise.reject(new Error('offline'))
      : real(u as never, i)) as typeof fetch;
  return () => (globalThis.fetch = real);
}
const cloudIds = async () => ((await listAsk(env, 'user_lin', { op: 'projects' })).projects ?? []).map((r) => r.id);

test('a turn-on that made its cloud project and failed to fill it deletes it: nothing is left in the cloud', async () => {
  const dir = tmpProject();
  const before = await cloudIds();
  const back = cut(/\/snapshots$/);
  await assert.rejects(run(dir, 'live_sync', { on: true, fresh: true }), /offline/);
  back();
  assert.equal(linkState(dir), 'local');
  assert.deepEqual(await cloudIds(), before, 'the half-made cloud project is gone');
  assert.deepEqual(unmade(), []);
  // on again: a cloud project of its own, filled
  await run(dir, 'live_sync', { on: true, fresh: true });
  assert.equal(linkState(dir), 'live');
  assert.equal((await cloudIds()).length, before.length + 1);
});

test('one the Hub cannot delete then is kept, and deleted once the Hub answers', async () => {
  const dir = tmpProject();
  const before = await cloudIds();
  const back = cut(/\/snapshots$|\/v1\/projects\/[^/]+$/);
  await assert.rejects(run(dir, 'live_sync', { on: true, fresh: true }), /offline/);
  back();
  assert.equal(linkState(dir), 'local');
  assert.equal(unmade().length, 1, 'kept for later');
  const made = unmade()[0]!;
  assert.deepEqual(await cloudIds(), before, 'never saved: in no list (docs/decisions/sync.md#create)');
  assert.equal((await metaOf(env, made))?.life, 'live');
  await deleteUnmade();
  assert.deepEqual(unmade(), []);
  assert.equal((await metaOf(env, made))?.life, 'gone');
});

test('only the Hub’s own not-found lets a pending deletion go, never an offline error naming a Hub at a 404 port (#1917)', async () => {
  const dir = tmpProject();
  const back = cut(/\/snapshots$|\/v1\/projects\/[^/]+$/);
  await assert.rejects(run(dir, 'live_sync', { on: true, fresh: true }), /offline/);
  back();
  assert.equal(unmade().length, 1);
  const made = unmade()[0]!;
  // the Hub away, at an address whose port holds 404: no request reaches anything, so nothing says the project is gone
  const real = globalThis.fetch;
  const retries = hubCall.retries;
  globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
  hubCall.retries = 0;
  try {
    for (const away of ['http://127.0.0.1:40399', 'http://127.0.0.1:40401', 'http://404.invalid:8404']) {
      process.env.MOGA_HUB_URL = away;
      await deleteUnmade();
      assert.deepEqual(unmade(), [made], `kept while ${away} is away`);
    }
  } finally {
    globalThis.fetch = real;
    hubCall.retries = retries;
    process.env.MOGA_HUB_URL = url;
  }
  assert.equal((await metaOf(env, made))?.life, 'live');
  // the Hub back: the deletion is carried out
  await deleteUnmade();
  assert.deepEqual(unmade(), []);
  assert.equal((await metaOf(env, made))?.life, 'gone');
  // one the Hub answers 404 for (deleted already, or never made): nothing left to delete
  for (const id of [made, 'pjaaaaaaaaaaaaaaaaaaaa']) {
    markUnmade(id, true);
    await deleteUnmade();
    assert.deepEqual(unmade(), [], `${id}: the Hub says there is no such project`);
  }
});

test('whether a project may change is said in one place: a link’s view changes nothing, a folder of its own anything', () => {
  const dir = tmpProject();
  assert.equal(readOnlyWhy(dir), null, 'local');
  const f = path.join(dir, 'moga.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), view: { project: 'pjviewed1111', token: 'x' } }));
  const ro = readOnlyWhy(dir);
  assert.match(ro!.why, /view of a public link/);
  leftCloud(dir, 'pjviewed1111');
  assert.equal(readOnlyWhy(dir), null, 'left: a project of its own, its edits stay here');
});

test('turning on a folder whose name a cloud project of theirs has makes no second one unless asked for one', async () => {
  const dir = tmpProject();
  const f = path.join(dir, 'moga.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), name: 'Promo' }));
  const first = await run(dir, 'live_sync', { on: true, fresh: true });
  // a copy of it that lost its binding (or another computer's copy): not a second "Promo"
  const copy = tmpProject();
  fs.writeFileSync(path.join(copy, 'moga.json'), fs.readFileSync(f));
  const before = await cloudIds();
  await assert.rejects(run(copy, 'live_sync', { on: true }), new RegExp(`named "Promo" already exists \\(${first.room}\\)`));
  assert.equal(linkState(copy), 'local');
  assert.deepEqual(await cloudIds(), before, 'nothing made');
  // the Hub away: no list, so nothing made either
  const back = cut(/\/v1\/me\/projects/);
  const other = tmpProject();
  await assert.rejects(run(other, 'live_sync', { on: true }));
  back();
  assert.deepEqual(await cloudIds(), before);
  // joining it instead makes this folder that project
  assert.equal((await run(copy, 'live_sync', { on: true, room: first.room })).room, first.room);
});

test('a cloud project opens in the folder bound to it, never in one a stale binding still names', async () => {
  const dir = tmpProject();
  const { room } = await run(dir, 'live_sync', { on: true, fresh: true });
  const other = tmpProject();
  const { room: theirs } = await run(other, 'live_sync', { on: true, fresh: true });
  // a binding left from before (another file for the same folder, as a changed path leaves): it names `other`
  fs.writeFileSync(
    path.join(process.env.MOGA_HOME!, 'cloud', 'pstale00000.json'),
    JSON.stringify({ hub: url, dir: other, project: room, base: null, baseFiles: {}, cache: {} }),
  );
  const { projects } = await run(dir, 'cloud_projects', { space: 'all' });
  const dirOf = (id: string) => projects.find((p: { id: string }) => p.id === id)?.dir;
  assert.equal(dirOf(room), dir);
  assert.equal(dirOf(theirs), other);
});

test('a project saved to the cloud for the first time joins its room at once in the host, as the web version has no tick to find it', async () => {
  const dir = tmpProject();
  host.on = true;
  try {
    // 新建工程 in the cloud: made on this computer, then cloud_save (studio/features/home-new.tsx)
    const { project } = await run(dir, 'cloud_save');
    assert.equal(linkState(dir), 'live');
    assert.ok(liveDirs().includes(dir), 'its room is joined, not left for a reload to find');
    assert.notEqual((liveSyncStatus(dir) as { state: string }).state, 'offline', 'the rail does not say offline');
    // let it go: no longer bound, the host's tick stops it
    unbind(dir, project);
    keepLive(() => [dir])();
    assert.ok(!liveDirs().includes(dir));
  } finally {
    host.on = false;
  }
});

test('while its first cloud save is on its way, a folder is getting into its room, never offline', async () => {
  const dir = tmpProject();
  host.on = true;
  const seen = new Set<string>();
  let project = '';
  try {
    let done = false;
    const saving = run(dir, 'cloud_save').finally(() => (done = true));
    // what the rail reads, as often as the save lets it, until the save lands
    while (!done) {
      seen.add((liveSyncStatus(dir) as { state: string }).state);
      await new Promise((r) => setTimeout(r, 2));
    }
    project = (await saving).project;
  } finally {
    // let it go: no longer bound, the host's tick stops it
    if (project) unbind(dir, project);
    keepLive(() => [dir])();
    host.on = false;
  }
  assert.ok(!seen.has('offline'), `the rail said offline during the first save (${[...seen].join(', ')})`);
  assert.ok(seen.has('connecting'), 'it said it was getting there once the folder was bound');
});
