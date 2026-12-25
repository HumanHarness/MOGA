// Whole projects on MOGA Hub (hub/projects.ts) and the operations that use them (ops/cloud.ts): cloud saves, two
// computers saving one project, quotas, and opening a copy of a project made public before projects were packages. Against the Worker in this process (hub/local.ts).
import { ownQuota, seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Change } from '../core/sync-patch.ts';
import { applyFor } from '../hub/room-apply.ts';
import { d1, r2, rooms, serve } from '../hub/local.ts';
import { chunkRow } from '../hub/ledger.ts';
import { sweep } from '../hub/projects.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { changesHere, cloudOf } from '../ops/cloud.ts';
import { filmProject, jsonProject, tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const localRooms = rooms(undefined, env);
env.ROOMS = localRooms;
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

// two people, signed in by a session the Hub knows
async function person(id: string, name: string) {
  const token = `mh_${id}.${'0'.repeat(64)}`;
  await seedPerson(env, id, name, null);
  await seedSession(env, id, token, false);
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

const laptop = filmProject();
let cloudId = '';

test('cloud_save keeps a private snapshot and sends only what the cloud lacks', async () => {
  as(ana);
  write(laptop, 'chats/c1.json', '{"messages":[]}');
  write(laptop, '.env', 'SECRET=1');
  write(laptop, 'out/render.mp4', 'not uploaded');
  const privateFiles = [
    'chats/c1.context',
    'components/card/.build/component.js',
    'library/waiting.json',
    'history/written',
    'media/clip.mp4.partial',
    'media/dot.png.moga-tmp',
    'packages/@moga/card/private.key',
    'pages/.env',
    'styles/blue/.secret',
  ];
  for (const rel of privateFiles) write(laptop, rel, 'device only');
  const first = await run(laptop, 'cloud_save');
  cloudId = first.project;
  assert.match(cloudId, /^pj[a-z2-7]{20}$/);
  assert.ok(first.uploaded > 0);
  assert.ok(first.used > 0 && first.quota === 1024 ** 3, 'Free: 1 GB');
  const m = JSON.parse(new TextDecoder().decode(new Uint8Array(await (await bucket.get(`snapshots/${first.snapshot}.json`))!.arrayBuffer())));
  assert.ok(m.files['moga.json'] && m.files['chats/c1.json'], 'a cloud save keeps the chats');
  assert.ok(!m.files['.env'] && !m.files['out/render.mp4'], '.env files and out/ never leave the computer');

  for (const rel of privateFiles) {
    assert.ok(!m.files[rel], rel);
    write(laptop, rel, 'changed on this device');
  }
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
  await ownQuota(env, 'user_ana', before + 10);
  write(laptop, 'media/big.bin', 'x'.repeat(5000));
  await assert.rejects(run(laptop, 'cloud_save'), /needs .* of cloud space/);
  assert.equal((await run(laptop, 'cloud_projects')).used, before);
  fs.rmSync(path.join(laptop, 'media/big.bin'));
  await ownQuota(env, 'user_ana', null);
});

test('a cloud project is not made public here (a project package is); delete gives the space back', async () => {
  as(ana);
  const r = await fetch(`${url}/v1/projects/${cloudId}/publish`, { method: 'POST', headers: { authorization: `Bearer ${ana}` }, body: '{}' });
  assert.equal(r.status, 404);
  assert.equal((await run(laptop, 'cloud_delete', { id: cloudId })).deleted, true);
  assert.equal((await run(laptop, 'cloud_projects')).used, 0);
});

test('a chunk no space holds is deleted an hour after it was let go, and not before', async () => {
  as(ana);
  const notes = 'sha256-' + crypto.createHash('sha256').update('one more file').digest('hex');
  const row = () => chunkRow(env, notes);
  assert.equal((await row())?.spaces, 0, 'the deleted project was the only one holding it');
  await sweep(env);
  assert.ok(await row(), 'let go just now: kept');
  assert.ok(bucket.keys().includes(`chunks/${notes.slice(7)}`));
  await sweep(env, Date.now() + 2 * 3_600_000);
  assert.equal(await row(), null, 'an hour on: its row goes');
  assert.ok(!bucket.keys().includes(`chunks/${notes.slice(7)}`), 'and its bytes');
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

test('a project opens before its large media; fetch_media brings them, and a save in between keeps them', async () => {
  as(ana);
  const dir = filmProject();
  const clip = crypto.randomBytes(400 * 1024);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), clip);
  fs.writeFileSync(path.join(dir, 'media/dot.png'), 'small');
  const saved = await run(dir, 'cloud_save');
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

  as(ana);
  await run(dir, 'cloud_delete', { id: saved.project });
});

test('a pull while a file is still to come: the cloud’s newer version is written, and the old download is not', async () => {
  as(ana);
  const dir = filmProject();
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
    const dir = filmProject();
    assert.equal((await run(dir, 'hub_me')).as, undefined, 'signed in: calls go as the person');
    const saved = await run(dir, 'cloud_save');
    const mine = (await run(dir, 'cloud_projects')).projects as { id: string; space: string }[];
    assert.equal(mine.find((p) => p.id === saved.project)?.space, 'user_bo', "Bo's space, not MOGA's");
    assert.ok(Array.isArray((await run(dir, 'hub_review', {})).requests), "MOGA's review still goes as MOGA");
  } finally {
    fs.rmSync(file, { force: true });
  }
  assert.equal((await run(filmProject(), 'hub_me')).as, 'moga', 'nobody signed in: the admin token acts as MOGA, and says so');
});

test('a project made here whose first save never came is let go by the Hub; the next save makes another', async () => {
  as(ana);
  const dir = filmProject();
  write(dir, 'media/big.bin', 'x'.repeat(5000));
  await ownQuota(env, 'user_ana', 10);
  await assert.rejects(run(dir, 'cloud_save'), /needs .* of cloud space/);
  await ownQuota(env, 'user_ana', null);
  const made = cloudOf(dir)!;
  assert.match(made, /^pj/);
  assert.ok(!(await run(dir, 'cloud_projects')).projects.some((p: { id: string }) => p.id === made), 'not listed before its first save');
  // a day later its room, holding nothing, lets it go (hub/room-meta.ts settle): as a deletion does
  assert.equal((await fetch(`${url}/v1/projects/${made}`, { method: 'DELETE', headers: { authorization: `Bearer ${ana}` } })).status, 200);
  const saved = await run(dir, 'cloud_save');
  assert.notEqual(saved.project, made);
  assert.ok((await run(dir, 'cloud_projects')).projects.some((p: { id: string }) => p.id === saved.project));
});

test('a private save from an older copy cannot roll back a live conversion or a newer saved format', async () => {
  as(ana);
  const dir = jsonProject();
  const first = await run(dir, 'cloud_save');
  const baseUrl = url + '/v1/projects/' + first.project;
  const headers = { authorization: 'Bearer ' + ana, 'content-type': 'application/json' };
  const manifest = await (await fetch(baseUrl + '/snapshots/' + first.snapshot, { headers })).json();
  const save = (opts: Record<string, unknown>) => fetch(baseUrl + '/snapshots', { method: 'POST', headers, body: JSON.stringify({ manifest, ...opts }) });
  const ok = await save({ base: first.snapshot });
  assert.equal(ok.status, 201, 'JSON saves remain compatible');
  const { snapshot: base } = await ok.json();
  const { core } = localRooms.all.get(first.project)!;
  const who = { id: 'user_ana', admin: false };
  const file = 'compositions/upgraded.tsx';
  const value = 'export default <Composition id="upgraded" width={640} height={480} duration={2} fps={30} />;';
  const apply = async (change: Change) => {
    const { said } = await applyFor(core, { who, changes: [change] });
    assert.ok('rev' in said, JSON.stringify(said));
  };
  const refuse = async (latest: string, opts: Record<string, unknown>) => {
    const before = bucket.keys().filter((k) => k.startsWith('snapshots/'));
    const res = await save(opts);
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /Update MOGA/);
    assert.equal((await (await fetch(baseUrl, { headers })).json()).latest, latest);
    assert.deepEqual(
      bucket.keys().filter((k) => k.startsWith('snapshots/')),
      before,
    );
  };
  await apply({ file, path: [], value });
  await refuse(base, { base });
  await refuse(base, { force: true });
  write(dir, file, value);
  const next = await run(dir, 'cloud_save', { force: true });
  await apply({ file, path: [], del: true });
  await refuse(next.snapshot, { base: next.snapshot });
  await refuse(next.snapshot, { base, force: true });
  await apply({ file: 'fonts/fonts.css', path: [], value: '/* font */' });
  await refuse(next.snapshot, { base: next.snapshot, projectFiles: true });
  await run(dir, 'cloud_delete', { id: first.project });
});
