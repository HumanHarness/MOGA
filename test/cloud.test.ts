// Whole projects on MOGA Hub (hub/projects.ts) and the operations that use them (ops/cloud.ts): cloud saves, two
// computers saving one project, quotas, publishing and opening a copy. Against the Worker in this process (hub/local.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { dayOf, type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, pending, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

// two people, signed in by a session the Hub knows
const t = new Date().toISOString();
async function person(id: string, name: string) {
  const token = `mh_${id}`;
  await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).bind(id, name, t, t).run();
  await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, ?, ?, ?)`)
    .bind(crypto.createHash('sha256').update(token).digest('hex'), id, t, t)
    .run();
  return token;
}
const ana = await person('user_ana', 'Ana');
const bo = await person('user_bo', 'Bo');
const as = (token: string) => (process.env.MOGA_HUB_TOKEN = token);

const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const write = (dir: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');

const laptop = tmpProject();
let cloudId = '';

test('cloud_save keeps a private snapshot and sends only what the cloud lacks', async () => {
  as(ana);
  write(laptop, 'chats/c1.json', '{"messages":[]}');
  write(laptop, '.env', 'SECRET=1');
  write(laptop, 'out/render.mp4', 'not uploaded');
  const first = await run(laptop, 'cloud_save');
  cloudId = first.project;
  assert.match(cloudId, /^pj[a-z2-7]{20}$/);
  assert.ok(first.uploaded > 0);
  assert.ok(first.used > 0 && first.quota === 1024 ** 3);
  const m = JSON.parse(new TextDecoder().decode(new Uint8Array(await (await bucket.get(`snapshots/${first.snapshot}.json`))!.arrayBuffer())));
  assert.ok(m.files['moga.json'] && m.files['chats/c1.json'], 'a cloud save keeps the chats');
  assert.ok(!m.files['.env'] && !m.files['out/render.mp4'], '.env files and out/ never leave the computer');

  const again = await run(laptop, 'cloud_save');
  assert.equal(again.uploaded, 0, 'nothing changed: nothing is sent');
  write(laptop, 'notes.md', 'one more file');
  const third = await run(laptop, 'cloud_save');
  assert.equal(third.uploaded, 'one more file'.length);

  const mine = await run(laptop, 'cloud_projects');
  assert.equal(mine.projects.length, 1);
  assert.equal(mine.projects[0].public, false);
  assert.equal(path.resolve(mine.projects[0].dir), path.resolve(laptop));

  as(bo);
  await assert.rejects(run(laptop, 'hub_project', { id: cloudId }), /no such project/, 'a private project is invisible to others');
  const chunk = m.files['moga.json'].chunks[0];
  assert.equal((await fetch(`${url}/v1/chunks/${chunk}?project=${cloudId}`)).status, 404, 'and so are its files');
});

let desktop = '';
test('another computer opens the cloud project; a save there and here does not silently overwrite', async () => {
  as(ana);
  const opened = await run(laptop, 'cloud_open', { id: cloudId, name: 'on the desktop' });
  desktop = opened.dir;
  assert.equal(opened.own, true);
  assert.equal(read(desktop, 'notes.md'), 'one more file');
  assert.equal(read(desktop, 'chats/c1.json'), '{"messages":[]}');

  // the desktop saves a change; the laptop, still unchanged, pulls it in
  write(desktop, 'notes.md', 'edited on the desktop');
  await run(desktop, 'cloud_save');
  const pulled = await run(laptop, 'cloud_pull');
  assert.deepEqual(
    pulled.updated.filter((f: string) => !f.startsWith('history/')),
    ['notes.md'],
  );
  assert.equal(read(laptop, 'notes.md'), 'edited on the desktop');
  assert.equal((await run(laptop, 'cloud_pull')).current, true);

  // both change: the second save is refused, a pull opens the cloud's beside it, force saves anyway
  write(desktop, 'notes.md', 'desktop again');
  await run(desktop, 'cloud_save');
  write(laptop, 'notes.md', 'laptop meanwhile');
  await assert.rejects(run(laptop, 'cloud_save'), /newer save of this project/);
  const both = await run(laptop, 'cloud_pull');
  assert.equal(both.conflict, true);
  assert.equal(read(both.opened.dir, 'notes.md'), 'desktop again');
  assert.equal(read(laptop, 'notes.md'), 'laptop meanwhile', 'nothing here is overwritten');
  const forced = await run(laptop, 'cloud_save', { force: true });
  const info = await run(laptop, 'hub_project', { id: cloudId });
  assert.equal(info.latest, forced.snapshot);
  assert.ok(info.snapshots.length >= 2, 'the desktop save stays in the history');
});

test('a save over the quota is refused and keeps nothing', async () => {
  as(ana);
  const before = (await run(laptop, 'cloud_projects')).used;
  await env.DB.prepare(`UPDATE users SET quota = ? WHERE id = 'user_ana'`)
    .bind(before + 10)
    .run();
  write(laptop, 'media/big.bin', 'x'.repeat(5000));
  await assert.rejects(run(laptop, 'cloud_save'), /needs .* of cloud space/);
  assert.equal((await run(laptop, 'cloud_projects')).used, before);
  fs.rmSync(path.join(laptop, 'media/big.bin'));
  await env.DB.prepare(`UPDATE users SET quota = NULL WHERE id = 'user_ana'`).run();
});

test('hub_publish_project makes a cleaned snapshot public; anyone opens a copy', async () => {
  as(ana);
  const cfg = JSON.parse(read(laptop, 'moga.json'));
  fs.writeFileSync(path.join(laptop, 'moga.json'), JSON.stringify({ ...cfg, codebases: [{ name: 'app', path: '/Users/ana/code/app' }] }));
  await assert.rejects(run(laptop, 'hub_publish_project', { license: 'CC-BY-4.0', rights: false }), /confirm you may share/);
  const card = await run(laptop, 'hub_publish_project', {
    title: 'Launch film',
    description: 'How the launch film was made',
    tags: ['launch'],
    license: 'CC-BY-4.0',
    rights: true,
  });
  assert.equal(card.public, true);
  assert.deepEqual(card.outside, ['/Users/ana/code/app']);
  // publishing leaves the owner's own newest save as it was: another computer of Ana's still gets the chats
  const mine = await run(laptop, 'cloud_open', { id: cloudId, name: 'on the desktop again' });
  assert.equal(read(mine.dir, 'chats/c1.json'), '{"messages":[]}');
  // later private saves do not change what is public
  write(laptop, 'notes.md', 'private thoughts');
  await run(laptop, 'cloud_save', { force: true });

  as(bo);
  const found = await run(laptop, 'hub_projects', { query: 'launch' });
  assert.equal(found.projects.length, 1);
  assert.equal(found.projects[0].title, 'Launch film');
  assert.equal(found.projects[0].publisher.name, 'Ana');
  const copy = await run(laptop, 'cloud_open', { id: cloudId });
  assert.equal(copy.own, false);
  assert.ok(!fs.existsSync(path.join(copy.dir, 'chats')), 'chats are not published');
  assert.notEqual(read(copy.dir, 'notes.md'), 'private thoughts');
  const m = JSON.parse(read(copy.dir, 'moga.json'));
  assert.equal(m.codebases, undefined, "the author's paths are not published");
  assert.deepEqual(
    { project: m.from.project, license: m.from.license, publisher: m.from.publisher },
    { project: cloudId, license: 'CC-BY-4.0', publisher: 'Ana' },
  );
  await Promise.all(pending);
  assert.equal((await run(laptop, 'hub_project', { id: cloudId })).opens, 1);
  const today = await env.DB.prepare(`SELECT count FROM project_opens WHERE project = ? AND day = ?`).bind(cloudId, dayOf()).first<{ count: number }>();
  assert.equal(today?.count, 1, 'an open counts toward its day');

  // Bo's copy is his: publishing it credits Ana
  const bosCard = await run(copy.dir, 'hub_publish_project', { license: 'CC-BY-4.0', rights: true });
  assert.match(bosCard.description, /Based on "Launch film" by Ana/);
});

test('a copy of a view-only project cannot be published; unpublish and delete', async () => {
  as(ana);
  await run(laptop, 'hub_publish_project', { title: 'Launch film', license: 'view-only', rights: true });
  as(bo);
  const copy = await run(laptop, 'cloud_open', { id: cloudId });
  await assert.rejects(run(copy.dir, 'hub_publish_project', { license: 'CC0-1.0', rights: true }), /to learn from only/);

  as(ana);
  await run(laptop, 'hub_unpublish_project', { id: cloudId });
  as(bo);
  await assert.rejects(run(laptop, 'hub_project', { id: cloudId }), /no such project/);
  as(ana);
  const r = await run(laptop, 'cloud_delete', { id: cloudId });
  assert.equal(r.deleted, true);
  assert.equal((await run(laptop, 'cloud_projects')).used, 0);
});

test('the Hub refuses a manifest that writes outside its project or lies about its chunks', async () => {
  as(ana);
  const auth = { authorization: `Bearer ${ana}`, 'content-type': 'application/json' };
  const p = await (await fetch(`${url}/v1/projects`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'x' }) })).json();
  const save = (files: unknown) =>
    fetch(`${url}/v1/projects/${p.id}/snapshots`, { method: 'POST', headers: auth, body: JSON.stringify({ manifest: { format: 1, name: 'x', files } }) });
  const h = 'sha256-' + 'a'.repeat(64);
  assert.equal((await save({ 'moga.json': { size: 1, sha256: h, chunks: [h] }, '../evil': { size: 1, sha256: h, chunks: [h] } })).status, 400);
  const missing = await save({ 'moga.json': { size: 1, sha256: h, chunks: [h] } });
  assert.equal(missing.status, 409);
  assert.deepEqual((await missing.json()).missing, [h]);
  const wrong = await fetch(`${url}/v1/chunks/${h}`, { method: 'PUT', headers: { authorization: `Bearer ${ana}` }, body: 'x' });
  assert.equal(wrong.status, 400, 'a chunk must be what its hash says');
});

test('a file larger than a chunk goes up in pieces and comes back whole', async () => {
  as(bo);
  const dir = tmpProject('components');
  const big = crypto.randomBytes(33 * 1024 * 1024 + 123);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/footage.bin'), big);
  const saved = await run(dir, 'cloud_save');
  assert.ok(saved.uploaded >= big.length);
  const opened = await run(dir, 'cloud_open', { id: saved.project });
  assert.ok(Buffer.compare(fs.readFileSync(path.join(opened.dir, 'media/footage.bin')), big) === 0);
  await run(dir, 'cloud_delete', { id: saved.project });
});

test('opening or saving a project reads and sends its chunks under a limit of their own; a refusal says when to try again', async () => {
  const counted: string[] = [];
  const limiter = (name: string, ok: boolean) => ({ limit: async () => (counted.push(name), { success: ok }) });
  const ctx = { waitUntil: () => {} };
  const { default: hub } = await import('../hub/worker.ts');
  const e = (rate: boolean, reads: boolean): Env => ({ ...env, RATE: limiter('rate', rate), READS: limiter('reads', reads) });
  // a chunk read counts against READS only, so RATE running out does not stop a project opening
  const chunk = await hub.fetch(new Request(`${url}/v1/chunks/${'0'.repeat(64)}?project=pnone`), e(false, true), ctx);
  assert.notEqual(chunk.status, 429);
  assert.deepEqual(counted.splice(0), ['reads']);
  // so does sending one, so saving a project of many files is not refused part way
  await hub.fetch(new Request(`${url}/v1/chunks/${'0'.repeat(64)}`, { method: 'PUT', body: 'x' }), e(false, true), ctx);
  assert.deepEqual(counted.splice(0), ['reads']);
  const listing = await hub.fetch(new Request(`${url}/v1/projects`), e(false, true), ctx);
  assert.equal(listing.status, 429);
  assert.equal(listing.headers.get('retry-after'), '60', 'the downloader waits the minute out instead of giving up');
  assert.deepEqual(counted.splice(0), ['rate']);
});

test('opens per day rank public projects hot and rising', async () => {
  const at = (days: number) => new Date(Date.now() - days * 86400e3).toISOString();
  for (const [id, days] of [
    ['pj_rank_a', 30],
    ['pj_rank_b', 20],
    ['pj_rank_c', 1],
  ] as const)
    await env.DB.prepare(
      `INSERT INTO projects (id, owner, name, title, published, opens, published_at, created_at, updated_at) VALUES (?, 'user_bo', ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, id, `rank ${id.slice(-1)}`, `sn_${id}`, id === 'pj_rank_a' ? 40 : 6, at(days), at(days), at(days))
      .run();
  const opened = (id: string, back: number, count: number) =>
    env.DB.prepare(`INSERT INTO project_opens (project, day, count) VALUES (?, ?, ?)`).bind(id, dayOf(back), count).run();
  await opened('pj_rank_a', 10, 30); // much opened the week before, quiet now
  await opened('pj_rank_a', 2, 2);
  await opened('pj_rank_b', 9, 1);
  await opened('pj_rank_b', 0, 5); // taking off
  await opened('pj_rank_c', 0, 1);
  const order = async (sort?: string) =>
    (await run(laptop, 'hub_projects', { query: 'rank', ...(sort ? { sort } : {}) })).projects.map((p: { id: string }) => p.id);
  assert.deepEqual(await order(), ['pj_rank_c', 'pj_rank_b', 'pj_rank_a'], 'newest published first');
  assert.deepEqual(await order('hot'), ['pj_rank_b', 'pj_rank_a', 'pj_rank_c']);
  assert.deepEqual(
    (await run(laptop, 'hub_projects', { query: 'rank', sort: 'hot' })).projects.map((p: { recent: number }) => p.recent),
    [5, 2, 1],
  );
  assert.deepEqual(await order('rising'), ['pj_rank_b'], 'rising needs 3 opens this week and more than the week before');
  assert.deepEqual(await order('opens'), ['pj_rank_a', 'pj_rank_c', 'pj_rank_b']);
  assert.equal((await fetch(`${url}/v1/projects?sort=loud`)).status, 400);
});

test("someone else's project opens before its large media; fetch_media brings them", async () => {
  as(ana);
  const dir = tmpProject();
  const clip = crypto.randomBytes(400 * 1024);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), clip);
  fs.writeFileSync(path.join(dir, 'media/dot.png'), 'small');
  const saved = await run(dir, 'cloud_save');
  await run(dir, 'hub_publish_project', { title: 'Clip film', license: 'CC0-1.0', rights: true });
  // one's own project comes whole, later or not: syncing it compares every file
  const mine = await run(dir, 'cloud_open', { id: saved.project, later: true });
  assert.ok(fs.existsSync(path.join(mine.dir, 'media/clip.mp4')) && mine.later === undefined);
  as(bo);
  const copy = await run(dir, 'cloud_open', { id: saved.project, later: true });
  assert.equal(copy.later, 1);
  assert.ok(!fs.existsSync(path.join(copy.dir, 'media/clip.mp4')));
  assert.equal(read(copy.dir, 'media/dot.png'), 'small');
  assert.equal((await run(copy.dir, 'info')).later, 1);
  assert.deepEqual(await run(copy.dir, 'fetch_media'), [{ kind: 'video', name: 'clip.mp4', path: 'media/clip.mp4' }]);
  assert.ok(Buffer.compare(fs.readFileSync(path.join(copy.dir, 'media/clip.mp4')), clip) === 0);
  assert.equal((await run(copy.dir, 'info')).later, undefined);
  as(ana);
  await run(dir, 'cloud_delete', { id: saved.project });
});
