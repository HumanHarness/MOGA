// Public read-only links to cloud projects (hub/shares.ts, docs/decisions/hub.md#public-shares): a paid owner shares a
// cloud project as it is now by an unguessable token anyone opens without an account, showing the parts its owner ticked;
// a lapsed plan or an organization's policy pauses it on the next open; reset and stop end it; a signed-in visitor copies
// it; MOGA takes one down; a live-synced room is shown when it is newer than the newest save. Against the Worker in this
// process, with a stand-in for the rooms.
import { seedPerson } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, rooms as localRooms, serve } from '../hub/local.ts';
import { orgAsk, session } from '../hub/space.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

/** The rooms, as far as a link reads them: the project each holds (rev, when it last changed, its files). */
const rooms = new Map<string, { rev: number; at: string; files: Record<string, unknown> }>();
const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
};
// each project's room keeps its record and saves (room-meta.ts), its link and counts (room-share.ts); what it holds of a
// live-synced project is the test's
env.ROOMS = localRooms((name) => rooms.get(name) ?? { rev: 0, at: null, files: {} }, env);
const { server, url } = await serve(env);
after(() => server.close());
process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_HUB_URL = url;

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
type Call = (path: string, init?: { method?: string; body?: unknown; raw?: Uint8Array }) => Promise<{ status: number; body: any; headers: Headers }>;
const caller =
  (token: string | null): Call =>
  async (path, init = {}) => {
    const r = await fetch(`${url}${path}`, {
      method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'),
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: (init.raw as BodyInit | undefined) ?? (init.body ? JSON.stringify(init.body) : undefined),
    });
    const text = await r.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {}
    return { status: r.status, body, headers: r.headers };
  };

/** Signs a person in: their user row, and a session in their own space (which starts their Plus trial). */
async function person(id: string, name: string) {
  await seedPerson(env, id, name, null);
  const token = tokenOf(id);
  await session(env, id, 'login', createHash('sha256').update(token).digest('hex'));
  return caller(token);
}
const ana = await person('user_ana', 'Ana');
const bo = await person('user_bo', 'Bo');
const anyone = caller(null);
const moga = caller('secret');

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const bytes = (s: string) => new TextEncoder().encode(s);

/** A save of these files into project `id`, as a cloud save sends it. */
async function save(as: Call, id: string, files: Record<string, string>) {
  const manifest: Record<string, unknown> = {};
  for (const [p, text] of Object.entries(files)) {
    const b = bytes(text);
    const h = sha(b);
    await as(`/v1/chunks/sha256-${h}`, { method: 'PUT', raw: b });
    manifest[p] = { size: b.length, sha256: `sha256-${h}`, chunks: [`sha256-${h}`] };
  }
  const r = await as(`/v1/projects/${id}/snapshots`, {
    body: { manifest: { format: 1, name: 'Launch film', files: manifest }, projectFiles: true, projectSources: true, force: true },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.snapshot as string;
}
const chunk = (text: string) => `sha256-${sha(bytes(text))}`;

async function project(as: Call, space?: string) {
  const r = await as('/v1/projects', { body: { name: 'Launch film', ...(space ? { space } : {}) } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}

const draft = `.branches/objects/${'1'.repeat(64)}.txt`;
const record = `.branches/records/${'2'.repeat(64)}.json`;
const FILES = {
  [draft]: 'unreleased TSX',
  [record]: 'private branch',
  'moga.json': JSON.stringify({ name: 'Launch film', codebases: ['/Users/ana/code/app'], references: ['/Users/ana/ref.png', 'refs/a.png'] }),
  'compositions/main.json': '{"layers":[]}',
  'media/clip.mp4': 'clip-v1',
  'chats/c1.json': 'a private chat',
  'history/commits.jsonl': 'a commit',
  'documents/brief.md': 'the brief',
  'library/judgements.json': 'a judgement',
  'out/main.mp4': 'a render',
  '.DS_Store': 'hidden',
};
const share = (as: Call, id: string, body: Record<string, unknown> = {}) => as(`/v1/projects/${id}/share`, { body });

test('a paid owner shares the project as it is now: the work always, the parts they tick, never their paths', async () => {
  const id = await project(ana);
  assert.equal((await share(ana, id)).status, 409, 'nothing in the cloud yet');
  await save(ana, id, FILES);

  const before = await ana(`/v1/projects/${id}/share`);
  assert.deepEqual([before.body.shared, before.body.allowed], [false, true]);
  assert.equal((await share(ana, id, { include: ['secrets'] })).status, 400);

  const made = await share(ana, id);
  assert.equal(made.status, 201);
  const token = made.body.token as string;
  assert.match(token, new RegExp(`^sh_${id}\\.[a-z2-7]{22}$`), 'the room (here: the project id) and a secret');
  assert.deepEqual([made.body.path, made.body.state, made.body.include], [`/s/${token}`, 'live', []]);

  const seen = await anyone(`/v1/shares/${token}`);
  assert.equal(seen.status, 200);
  assert.equal(seen.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.deepEqual(Object.keys(seen.body.files).sort(), ['compositions/main.json', 'media/clip.mp4', 'moga.json']);
  assert.deepEqual(JSON.parse(seen.body.files['moga.json']), { name: 'Launch film', references: ['refs/a.png'] });
  assert.deepEqual([seen.body.source, seen.body.publisher.name, seen.body.allow_copy], ['save', 'Ana', true]);

  const got = await fetch(`${url}/v1/chunks/${chunk('clip-v1')}?share=${token}`);
  assert.deepEqual([got.status, await got.text()], [200, 'clip-v1']);
  // a file the link leaves out is not read through it, nor is moga.json with its paths
  for (const left of ['a private chat', FILES['moga.json'], 'a render'])
    assert.equal((await fetch(`${url}/v1/chunks/${chunk(left)}?share=${token}`)).status, 404, left);
  // the project id alone opens nothing to anyone else
  assert.equal((await anyone(`/v1/projects/${id}`)).status, 404);
  assert.equal((await bo(`/v1/projects/${id}/share`)).status, 404);

  // ticking chats and history shows them at once, on the same link
  const ticked = await share(ana, id, { include: ['history', 'chats'] });
  assert.deepEqual([ticked.status, ticked.body.token, ticked.body.include], [200, token, ['chats', 'history']]);
  const more = await anyone(`/v1/shares/${token}`);
  for (const file of [draft, record]) assert.equal((await fetch(`${url}/v1/chunks/${chunk(FILES[file]!)}?share=${token}`)).status, 404);
  assert.deepEqual(Object.keys(more.body.files).sort(), ['chats/c1.json', 'compositions/main.json', 'history/commits.jsonl', 'media/clip.mp4', 'moga.json']);
  assert.equal((await fetch(`${url}/v1/chunks/${chunk('a private chat')}?share=${token}`)).status, 200);

  // a newer save shows at once: no snapshot to update
  await save(ana, id, { ...FILES, 'compositions/main.json': '{"layers":[1]}' });
  assert.equal((await anyone(`/v1/shares/${token}`)).body.files['compositions/main.json'].$bytes.sha256, chunk('{"layers":[1]}'));
});

test('a live-synced project shows its room when the room is newer than the newest save', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"name":"x"}', 'media/a.bin': 'a-bytes' });
  const token = (await share(ana, id)).body.token;
  rooms.set(id, {
    rev: 7,
    at: new Date(Date.now() + 1000).toISOString(),
    files: {
      'moga.json': { name: 'x', codebases: ['/Users/ana/app'] },
      'compositions/live.json': { layers: [] },
      'media/b.bin': { $bytes: { size: 7, sha256: chunk('b-bytes'), chunks: [chunk('b-bytes')] } },
      'chats/c.json': { messages: [] },
    },
  });
  const seen = await anyone(`/v1/shares/${token}`);
  assert.deepEqual([seen.body.source, seen.body.rev], ['room', 7]);
  assert.match(seen.body.room, new RegExp(`/v1/rooms/${id}$`));
  assert.deepEqual(seen.body.files['moga.json'], { name: 'x' });
  assert.deepEqual(Object.keys(seen.body.files).sort(), ['compositions/live.json', 'media/b.bin', 'moga.json']);
  rooms.delete(id);
});

test('what a room tells a viewer: only the parts its link shows, moga.json cleaned whole', async () => {
  const { publicChanges } = await import('../hub/shares.ts');
  const files = { 'moga.json': { name: 'x', codebases: ['/a'] } };
  assert.deepEqual(
    publicChanges(
      [
        { file: 'chats/c.json', path: ['messages'], value: [] },
        { file: 'compositions/a.json', path: ['layers'], value: [] },
        { file: 'moga.json', path: ['codebases'], value: ['/a'] },
      ],
      files,
    ),
    [
      { file: 'compositions/a.json', path: ['layers'], value: [] },
      { file: 'moga.json', path: [], value: { name: 'x' } },
    ],
  );
  assert.deepEqual(
    publicChanges(
      [draft, record].map((file) => ({ file, path: [], value: FILES[file] })),
      files,
      ['chats', 'history', 'documents', 'feedback'],
    ),
    [],
  );
  assert.equal(publicChanges([{ file: 'chats/c.json', path: [], del: true }], files, ['chats']).length, 1);
});

test('a lapsed plan pauses the link on its next open, and paying again brings back the same link', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"b":1}', 'media/x.bin': 'x-bytes' });
  const token = (await share(ana, id)).body.token;

  await moga('/v1/admin/plans/user_ana', { method: 'PUT', body: { plan: 'free', trial: null } });
  const paused = await anyone(`/v1/shares/${token}`);
  assert.deepEqual([paused.status, paused.body.state, paused.body.reason], [410, 'paused', 'plan']);
  assert.equal((await fetch(`${url}/v1/chunks/${chunk('x-bytes')}?share=${token}`)).status, 404);
  assert.equal((await ana(`/v1/projects/${id}/share`)).body.state, 'paused');
  assert.equal((await share(ana, id)).status, 402);

  await moga('/v1/admin/plans/user_ana', { method: 'PUT', body: { plan: 'plus', until: null } });
  assert.equal((await anyone(`/v1/shares/${token}`)).status, 200);
});

test('reset ends the old link and stop ends it; sharing again makes a new one, never the ended one', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"c":1}' });
  const token = (await share(ana, id)).body.token;
  const reset = await ana(`/v1/projects/${id}/share/reset`, { body: {} });
  assert.notEqual(reset.body.token, token);
  assert.equal((await anyone(`/v1/shares/${token}`)).status, 404);
  assert.equal((await anyone(`/v1/shares/${reset.body.token}`)).status, 200);
  assert.equal((await ana(`/v1/projects/${id}/share`, { method: 'DELETE' })).body.shared, false);
  assert.equal((await anyone(`/v1/shares/${reset.body.token}`)).status, 404);
  const again = (await share(ana, id)).body.token;
  assert.ok(![token, reset.body.token].includes(again));
  assert.equal((await anyone(`/v1/shares/${reset.body.token}`)).status, 404);
  assert.equal((await anyone(`/v1/shares/${again}`)).status, 200);
});

test("a link's visits are counted in its room for its owner: opens, and visitors once a day; the owner's own opens are not", async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"v":1}' });
  const token = (await share(ana, id)).body.token as string;
  const open = (ip: string, as: Call = anyone) =>
    fetch(`${url}/v1/shares/${token}`, { headers: { 'cf-connecting-ip': ip, ...(as === ana ? { authorization: `Bearer ${tokenOf('user_ana')}` } : {}) } });
  await Promise.all([open('203.0.113.1'), open('203.0.113.1'), open('203.0.113.2')]);
  await open('203.0.113.9', ana);
  await bo(`/v1/shares/${token}`);
  // the counts land after the answer (waitUntil): wait for the room to have them
  let info: any;
  for (let i = 0; i < 50; i++) {
    info = (await ana(`/v1/projects/${id}/share`)).body;
    if (info.views >= 4) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(info.views, 4, 'three anonymous opens and Bo; not Ana, whose project it is');
  assert.equal(info.days.length, 1);
  assert.deepEqual([info.days[0].opens, info.days[0].visitors], [4, 3], 'one visitor opening twice at once counts once');
  // a wrong secret on the right room opens nothing and counts nothing
  const wrong = token.replace(/\.[a-z2-7]+$/, '.' + 'a'.repeat(22));
  assert.equal((await anyone(`/v1/shares/${wrong}`)).status, 404);
  assert.equal((await anyone(`/v1/shares/sh_nope.${'a'.repeat(22)}`)).status, 404);
  // stopping the link lets its counts go with it
  await ana(`/v1/projects/${id}/share`, { method: 'DELETE' });
  const fresh = (await share(ana, id)).body;
  assert.deepEqual([fresh.views, fresh.days], [0, []]);
});

test('a signed-in visitor may copy what a link shows, when its owner lets them', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"e":1}', 'media/e.bin': 'e-bytes', 'chats/c.json': 'chat' });
  const token = (await share(ana, id)).body.token;
  assert.equal((await anyone(`/v1/shares/${token}/copy`, { body: {} })).status, 401);
  const copied = await bo(`/v1/shares/${token}/copy`, { body: {} });
  assert.equal(copied.status, 200, JSON.stringify(copied.body));
  assert.deepEqual(Object.keys(copied.body.files).sort(), ['media/e.bin', 'moga.json']);
  assert.equal(copied.body.size, 'e-bytes'.length);

  await share(ana, id, { allow_copy: false });
  assert.equal((await bo(`/v1/shares/${token}/copy`, { body: {} })).status, 403);
});

test("an organization's policy decides: off by default, admins only, or any member; tightening it pauses its links", async () => {
  const org = 'org_studio';
  await orgAsk(env, org, { op: 'org', set: { name: 'Studio A', owner: 'user_ana', seats: 2, quota: null, created: '', plan: 'team' } });
  await orgAsk(env, org, { op: 'member', user: 'user_ana', role: 'admin', add: true });
  await orgAsk(env, org, { op: 'member', user: 'user_bo', role: 'member', add: true });
  await orgAsk(env, 'user_ana', { op: 'orgs', set: { [org]: 'owner' } });
  await orgAsk(env, 'user_bo', { op: 'orgs', set: { [org]: 'member' } });

  const id = await project(ana, org);
  await save(bo, id, { 'moga.json': '{"f":1}' });

  assert.equal((await bo(`/v1/orgs/${org}/policy`)).body.public_share, 'off');
  const off = await share(bo, id);
  assert.deepEqual([off.status, off.body.reason], [403, 'policy']);
  assert.equal((await bo(`/v1/orgs/${org}/policy`, { method: 'PUT', body: { public_share: 'members' } })).status, 403);

  assert.equal((await ana(`/v1/orgs/${org}/policy`, { method: 'PUT', body: { public_share: 'admins' } })).body.public_share, 'admins');
  assert.equal((await share(bo, id)).status, 403);
  const made = await share(ana, id);
  assert.equal(made.status, 201);
  assert.equal((await anyone(`/v1/shares/${made.body.token}`)).body.publisher.name, 'Studio A');

  await ana(`/v1/orgs/${org}/policy`, { method: 'PUT', body: { public_share: 'members' } });
  assert.equal((await share(bo, id)).status, 200);

  await ana(`/v1/orgs/${org}/policy`, { method: 'PUT', body: { public_share: 'off' } });
  const paused = await anyone(`/v1/shares/${made.body.token}`);
  assert.deepEqual([paused.status, paused.body.reason], [410, 'policy']);
  // a member may still stop it
  assert.equal((await bo(`/v1/projects/${id}/share`, { method: 'DELETE' })).body.shared, false);

  const trail = (await moga(`/v1/admin/audit?target=${org}`)).body.audit.map((a: any) => a.action);
  assert.deepEqual(trail, ['share.policy', 'share.policy', 'share.policy']);
  const shared = (await moga(`/v1/admin/audit?target=${id}`)).body.audit.map((a: any) => [a.action, a.actor]);
  assert.deepEqual(shared, [
    ['share.stop', 'user_bo'],
    ['share.update', 'user_bo'],
    ['share', 'user_ana'],
  ]);
});

test('MOGA takes a link down with a reason, and puts it back', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"g":1}' });
  const token = (await share(ana, id)).body.token;
  assert.equal((await ana(`/v1/admin/shares/${token}`, { method: 'PUT', body: { reason: 'x' } })).status, 403);
  assert.equal((await moga(`/v1/admin/shares/${token}`, { method: 'PUT', body: { reason: 'reported: not theirs' } })).status, 200);
  const gone = await anyone(`/v1/shares/${token}`);
  assert.deepEqual([gone.status, gone.body.state, gone.body.reason], [410, 'taken_down', 'reported: not theirs']);
  assert.equal((await ana(`/v1/projects/${id}/share`)).body.state, 'taken_down');
  await moga(`/v1/admin/shares/${token}`, { method: 'PUT', body: { reason: null } });
  assert.equal((await anyone(`/v1/shares/${token}`)).status, 200);
});

test('deleting a project deletes its link', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"h":1}' });
  const token = (await share(ana, id)).body.token;
  await ana(`/v1/projects/${id}`, { method: 'DELETE' });
  assert.equal((await anyone(`/v1/shares/${token}`)).status, 404);
});

test('the operations: cloud_share gives the url, cloud_share_info and cloud_unshare follow it, as the CLI and MCP run them', async () => {
  process.env.MOGA_HUB_TOKEN = tokenOf('user_ana');
  const dir = tmpProject();
  const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
  await assert.rejects(run('cloud_share'), /save it first/);
  await run('cloud_save');
  const made = await run('cloud_share', { include: ['chats'] });
  assert.match(made.url, /^https:\/\/app\.trymoga\.app\/s\/sh_[A-Za-z0-9]{8,64}\.[a-z2-7]{22}$/);
  assert.deepEqual([made.state, made.include], ['live', ['chats']]);
  assert.equal((await anyone(`/v1/shares/${made.token}`)).status, 200);
  assert.equal((await run('cloud_share_info')).url, made.url);
  assert.equal((await run('cloud_share_reset')).url === made.url, false);
  assert.equal((await run('cloud_unshare')).shared, false);
  delete process.env.MOGA_HUB_TOKEN;
});

test('share_open opens what a link shows, view-only; copy_shared copies it into your own cloud, no longer following it', async () => {
  const id = await project(ana);
  await save(ana, id, {
    'moga.json': JSON.stringify({ name: 'Launch film', codebases: ['/Users/ana/x'] }),
    'compositions/main.json': '{"elements":[]}',
    'chats/c.json': 'chat',
  });
  const link = `https://app.trymoga.app/s/${(await share(ana, id)).body.token}`;
  const at = tmpProject();
  const run = (name: string, input: Record<string, unknown> = {}, dir = at): Promise<any> => registry.run(name, input, createContext(dir));

  delete process.env.MOGA_HUB_TOKEN;
  const opened = await run('share_open', { link });
  assert.deepEqual(fs.readdirSync(opened.dir).sort(), ['compositions', 'moga.json']);
  const cfg = JSON.parse(fs.readFileSync(path.join(opened.dir, 'moga.json'), 'utf8'));
  assert.equal(cfg.codebases, undefined);
  assert.equal(cfg.view.project, id);
  await assert.rejects(run('put_asset', { name: 'a', asset: { type: 'text', props: {} } }, opened.dir), /view of a public link/);
  await assert.rejects(run('copy_shared', { link }), /sign/i);
  await save(ana, id, { 'moga.json': '{"name":"Launch film"}', 'compositions/main.json': '{"elements":[1]}' });
  const again = await run('share_open', { link: link + '?c=main' });
  assert.equal(again.id, opened.id);
  assert.equal(fs.readFileSync(path.join(again.dir, 'compositions/main.json'), 'utf8'), '{"elements":[1]}');

  process.env.MOGA_HUB_TOKEN = tokenOf('user_bo');
  const copy = await run('copy_shared', { link });
  assert.notEqual(copy.cloud, id);
  assert.equal(copy.from, id);
  const mine = JSON.parse(fs.readFileSync(path.join(copy.dir, 'moga.json'), 'utf8'));
  assert.equal(mine.view, undefined);
  assert.equal(mine.from.project, id);
  assert.equal(fs.existsSync(path.join(copy.dir, 'chats')), false);
  delete process.env.MOGA_HUB_TOKEN;
});

test('a link lets its viewers download the whole project, media included, only when its owner allows it', async () => {
  const id = await project(ana);
  await save(ana, id, { 'moga.json': '{"name":"Launch film"}', 'compositions/main.json': '{"elements":[]}', 'media/clip.mp4': 'clip-v1' });
  const made = await share(ana, id);
  assert.equal(made.body.allow_download, false);
  assert.equal((await anyone(`/v1/shares/${made.body.token}`)).body.allow_download, false);
  const link = `https://app.trymoga.app/s/${made.body.token}`;
  const at = tmpProject();
  const run = (name: string, input: Record<string, unknown> = {}, dir = at): Promise<any> => registry.run(name, input, createContext(dir));

  delete process.env.MOGA_HUB_TOKEN;
  const closed = await run('share_open', { link });
  await assert.rejects(run('pack_project', {}, closed.dir), /does not let it be downloaded/);
  await assert.rejects(run('export_project', { to: fs.mkdtempSync(path.join(os.tmpdir(), 'to-')) }, closed.dir), /does not let it be downloaded/);
  process.env.MOGA_HUB_TOKEN = tokenOf('user_bo');
  await assert.rejects(run('cloud_save', {}, closed.dir), /copy_shared/);
  delete process.env.MOGA_HUB_TOKEN;

  assert.equal((await share(ana, id, { allow_download: true })).body.allow_download, true);
  assert.equal((await share(ana, id, { include: ['chats'] })).body.allow_download, true, 'changing another option keeps it');
  const open = await run('share_open', { link });
  assert.equal(open.view.allow_download, true);
  const packed = await run('pack_project', {}, open.dir);
  const { unzipSync } = await import('fflate');
  const files = unzipSync(new Uint8Array(fs.readFileSync(packed.file)));
  assert.equal(new TextDecoder().decode(files['media/clip.mp4']), 'clip-v1');
  const cfg = JSON.parse(new TextDecoder().decode(files['moga.json']));
  assert.deepEqual([cfg.view, cfg.from.project, cfg.from.share], [undefined, id, made.body.token], 'the download is one’s own, saying where it came from');
});

test('share_open and copy_shared open before the large media; they come after, through the link, then from the copy', async () => {
  const id = await project(ana);
  const big = 'v'.repeat(300 * 1024);
  await save(ana, id, { 'moga.json': '{"name":"Launch film"}', 'compositions/main.json': '{"elements":[]}', 'media/big.mp4': big, 'media/dot.png': 'dot' });
  const link = `https://app.trymoga.app/s/${(await share(ana, id)).body.token}`;
  const at = tmpProject();
  const run = (name: string, input: Record<string, unknown> = {}, dir = at): Promise<any> => registry.run(name, input, createContext(dir));

  delete process.env.MOGA_HUB_TOKEN;
  const view = await run('share_open', { link, later: true });
  assert.equal(view.later, 1);
  assert.equal(fs.existsSync(path.join(view.dir, 'media/big.mp4')), false);
  assert.equal(fs.readFileSync(path.join(view.dir, 'media/dot.png'), 'utf8'), 'dot');
  assert.deepEqual(await run('fetch_media', {}, view.dir), [{ kind: 'video', name: 'big.mp4', path: 'media/big.mp4' }], 'a view brings it too');
  assert.equal(fs.readFileSync(path.join(view.dir, 'media/big.mp4'), 'utf8'), big);

  process.env.MOGA_HUB_TOKEN = tokenOf('user_bo');
  const copy = await run('copy_shared', { link, later: true });
  assert.equal(copy.later, 1);
  const coming = JSON.parse(fs.readFileSync(path.join(copy.dir, 'library/media-later.json'), 'utf8'));
  assert.equal(coming[0].from.cloud, copy.cloud, 'it comes from the copy, not the link its owner may close');
  assert.equal((await ana(`/v1/projects/${id}/share`, { method: 'DELETE' })).status, 200, 'the owner closes the link');
  assert.deepEqual(await run('fetch_media', {}, copy.dir), [{ kind: 'video', name: 'big.mp4', path: 'media/big.mp4' }]);
  assert.equal(fs.readFileSync(path.join(copy.dir, 'media/big.mp4'), 'utf8'), big);
  delete process.env.MOGA_HUB_TOKEN;
});
