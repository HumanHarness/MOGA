// Whole projects on MOGA Hub (hub/projects.ts) and the operations that use them (ops/cloud.ts): cloud saves, two
// computers saving one project, quotas, and opening a copy of a project made public before projects were packages. Against the Worker in this process (hub/local.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { changesHere } from '../ops/cloud.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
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
  assert.ok(first.used > 0 && first.quota === 1024 ** 3, 'Free: 1 GB');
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
  const seen = await fetch(`${url}/v1/projects/${cloudId}`, { headers: { authorization: `Bearer ${bo}` } });
  assert.equal(seen.status, 404, 'a private project is invisible to others');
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
  const info = await (await fetch(`${url}/v1/projects/${cloudId}`, { headers: { authorization: `Bearer ${ana}` } })).json();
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

test('a project is no longer made public here: the Hub points to the Marketplace; delete gives the space back', async () => {
  as(ana);
  const r = await fetch(`${url}/v1/projects/${cloudId}/publish`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ana}`, 'content-type': 'application/json' },
    body: JSON.stringify({ license: 'CC-BY-4.0', rights: true }),
  });
  assert.equal(r.status, 410);
  assert.match((await r.json()).error, /project package/);
  assert.equal((await run(laptop, 'cloud_delete', { id: cloudId })).deleted, true);
  assert.equal((await run(laptop, 'cloud_projects')).used, 0);
});

test('a chunk no space holds is deleted an hour after it was let go, and not before', async () => {
  as(ana);
  const notes = 'sha256-' + crypto.createHash('sha256').update('one more file').digest('hex');
  const row = () => env.DB.prepare(`SELECT spaces, released_at FROM chunks WHERE hash = ?`).bind(notes).first<{ spaces: number; released_at: string }>();
  assert.equal((await row())?.spaces, 0, 'the deleted project was the only one holding it');
  const sweepAfterASave = async () => {
    const dir = tmpProject();
    const saved = await run(dir, 'cloud_save');
    await run(dir, 'cloud_delete', { id: saved.project });
    await new Promise((r) => setTimeout(r, 200));
  };
  await env.DB.prepare(`UPDATE chunks SET created_at = '2000-01-01T00:00:00.000Z' WHERE hash = ?`).bind(notes).run();
  await sweepAfterASave();
  assert.ok(await row(), 'let go just now: kept');
  await env.DB.prepare(`UPDATE chunks SET released_at = '2000-01-01T00:00:00.000Z' WHERE hash = ?`).bind(notes).run();
  await sweepAfterASave();
  assert.equal(await row(), null);
  assert.ok(!bucket.keys().includes(`chunks/${notes.slice(7)}`));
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

test("a project opens before its large media, one's own too; fetch_media brings them, and a save in between keeps them", async () => {
  as(ana);
  const dir = tmpProject();
  const clip = crypto.randomBytes(400 * 1024);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), clip);
  fs.writeFileSync(path.join(dir, 'media/dot.png'), 'small');
  const saved = await run(dir, 'cloud_save');
  // public as projects were before they became packages (only the Hub's own migration of them is left)
  await env.DB.prepare(`UPDATE projects SET published = latest, title = 'Clip film', license = 'view-only', published_at = ? WHERE id = ?`)
    .bind(t, saved.project)
    .run();
  const snapshot = async (id: string) =>
    JSON.parse(new TextDecoder().decode(new Uint8Array(await (await bucket.get(`snapshots/${id}.json`))!.arrayBuffer()))) as {
      files: Record<string, { sha256: string }>;
    };
  const before = (await snapshot(saved.snapshot)).files['media/clip.mp4'];

  // one's own: opens with its documents; the clip is not there yet, and nothing takes it for deleted
  const mine = await run(dir, 'cloud_open', { id: saved.project, later: true });
  assert.equal(mine.later, 1);
  assert.ok(!fs.existsSync(path.join(mine.dir, 'media/clip.mp4')));
  assert.equal(read(mine.dir, 'media/dot.png'), 'small');
  assert.equal(changesHere(mine.dir, mine.name).work, false, 'a file still to come is no change here');
  write(mine.dir, 'compositions/new.json', '{"elements":[]}');
  const between = await run(mine.dir, 'cloud_save');
  const files = (await snapshot(between.snapshot)).files;
  assert.deepEqual(files['media/clip.mp4'], before, 'a save before it came still names the clip, as the cloud has it');
  assert.equal(files['library/media-later.json'], undefined, 'the list is this copy’s own');
  assert.equal(between.uploaded < clip.length, true, 'and sends none of its bytes');
  assert.deepEqual(await run(mine.dir, 'fetch_media'), [{ kind: 'video', name: 'clip.mp4', path: 'media/clip.mp4' }]);
  assert.ok(Buffer.compare(fs.readFileSync(path.join(mine.dir, 'media/clip.mp4')), clip) === 0, 'read as its owner');
  assert.equal((await run(mine.dir, 'info')).later, undefined);

  // someone else's
  as(bo);
  const copy = await run(dir, 'cloud_open', { id: saved.project, later: true });
  assert.equal(copy.later, 1);
  assert.ok(!fs.existsSync(path.join(copy.dir, 'media/clip.mp4')));
  assert.equal((await run(copy.dir, 'info')).later, 1);
  assert.deepEqual(await run(copy.dir, 'fetch_media'), [{ kind: 'video', name: 'clip.mp4', path: 'media/clip.mp4' }]);
  assert.ok(Buffer.compare(fs.readFileSync(path.join(copy.dir, 'media/clip.mp4')), clip) === 0);
  assert.equal((await run(copy.dir, 'info')).later, undefined);
  as(ana);
  await run(dir, 'cloud_delete', { id: saved.project });
});

test('a pull while a file is still to come: the cloud’s newer version is written, and the old download is not', async () => {
  as(ana);
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), crypto.randomBytes(300 * 1024));
  const saved = await run(dir, 'cloud_save');
  const other = await run(dir, 'cloud_open', { id: saved.project, later: true });
  assert.equal(other.later, 1);
  const v2 = crypto.randomBytes(300 * 1024);
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), v2);
  await run(dir, 'cloud_save');
  const pulled = await run(other.dir, 'cloud_pull');
  assert.ok(pulled.updated.includes('media/clip.mp4'), JSON.stringify(pulled));
  assert.equal((await run(other.dir, 'info')).later, undefined, 'it left the list');
  assert.deepEqual(await run(other.dir, 'fetch_media'), []);
  assert.ok(Buffer.compare(fs.readFileSync(path.join(other.dir, 'media/clip.mp4')), v2) === 0);
  await run(dir, 'cloud_delete', { id: saved.project });
});

test("a person signed in here saves as themselves even with MOGA's admin token in the environment", async () => {
  const file = path.join(process.env.MOGA_HOME!, 'hub.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ hub: process.env.MOGA_HUB_URL, token: bo, user: { id: 'user_bo', name: 'Bo' } }));
  as('secret');
  try {
    const dir = tmpProject();
    assert.equal((await run(dir, 'hub_me')).as, undefined, 'signed in: calls go as the person');
    const saved = await run(dir, 'cloud_save');
    const mine = (await run(dir, 'cloud_projects')).projects as { id: string; space: string }[];
    assert.equal(mine.find((p) => p.id === saved.project)?.space, 'user_bo', "Bo's space, not MOGA's");
    assert.ok(Array.isArray((await run(dir, 'hub_review', {})).requests), "MOGA's review still goes as MOGA");
  } finally {
    fs.rmSync(file, { force: true });
  }
  assert.equal((await run(tmpProject(), 'hub_me')).as, 'moga', 'nobody signed in: the admin token acts as MOGA, and says so');
});
