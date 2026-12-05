// Public projects moved into the Marketplace (hub/move-projects.ts): each one under an open licence becomes a project
// package with its title, cover, opens and media (left in the Hub's chunks), found with hub_search kind project and
// opened as a new project; one under a licence the Marketplace refuses stays as it was. Against the Hub in this process.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { d1, r2, serve } from '../hub/local.ts';
import { dayOf, type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, pending, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const t = new Date().toISOString();
const ana = 'mh_user_ana';
await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES ('user_ana', 'Ana', ?, ?)`).bind(t, t).run();
await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, 'user_ana', ?, ?)`)
  .bind(crypto.createHash('sha256').update(ana).digest('hex'), t, t)
  .run();
const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const move = async (dry = false) =>
  (await (await fetch(`${url}/v1/admin/move-projects${dry ? '?dry=1' : ''}`, { method: 'POST', headers: { authorization: 'Bearer secret' } })).json()) as {
    moved: { project: string; name: string; files: number; media: number }[];
    skipped: { project: string; why: string }[];
  };

/** Saves a project to the cloud as Ana and makes it public as public projects were made before they moved. */
async function madePublic(dir: string, title: string, license: string, opens = 0) {
  process.env.MOGA_HUB_TOKEN = ana;
  const saved = await run(dir, 'cloud_save');
  await env.DB.prepare(`UPDATE projects SET published = latest, title = ?, description = ?, license = ?, opens = ?, published_at = ?, tags = ? WHERE id = ?`)
    .bind(title, `${title}, made public`, license, opens, t, 'Launch, Product Demo', saved.project)
    .run();
  return saved.project as string;
}

const film = tmpProject('sample');
fs.mkdirSync(path.join(film, 'chats'), { recursive: true });
fs.writeFileSync(path.join(film, 'chats/c1.json'), '{"messages":[]}');
const filmId = await madePublic(film, 'Launch film', 'CC-BY-4.0', 7);
const png = new PNG({ width: 16, height: 9 });
png.data.fill(200);
await fetch(`${url}/v1/projects/${filmId}/cover`, { method: 'POST', headers: { authorization: `Bearer ${ana}` }, body: new Uint8Array(PNG.sync.write(png)) });
await env.DB.prepare(`INSERT INTO project_opens (project, day, count) VALUES (?, ?, 5), (?, ?, 2)`).bind(filmId, dayOf(1), filmId, dayOf(10)).run();
const lesson = await madePublic(tmpProject(), 'Teaser to learn from', 'view-only');
delete process.env.MOGA_HUB_TOKEN;

test('only MOGA moves public projects, and a dry run changes nothing', async () => {
  assert.equal((await fetch(`${url}/v1/admin/move-projects`, { method: 'POST', headers: { authorization: `Bearer ${ana}` } })).status, 403);
  const dry = await move(true);
  assert.deepEqual(
    dry.moved.map((m) => [m.project, m.name]),
    [[filmId, 'launch-film']],
  );
  assert.deepEqual(
    dry.skipped.map((s) => s.project),
    [lesson],
  );
  assert.match(dry.skipped[0].why, /not one the Marketplace takes/);
  assert.equal((await (await fetch(`${url}/v1/packages?kind=project`)).json()).packages.length, 0);
});

test('a public project becomes a project package: its title, cover, opens and media, and it is no longer listed apart', async () => {
  const r = await move();
  assert.equal(r.moved.length, 1);
  assert.equal(r.moved[0].media, 4, "the sample's video and sound stay in the Hub's chunks");
  const [card] = (await (await fetch(`${url}/v1/packages?kind=project`)).json()).packages;
  assert.equal(card.name, 'launch-film');
  assert.equal(card.title, 'Launch film');
  assert.equal(card.description, 'Launch film, made public');
  assert.equal(card.license, 'CC-BY-4.0');
  assert.equal(card.publisher.name, 'Ana');
  assert.equal(card.imports, 7, 'its opens carry over');
  assert.deepEqual(card.tags, ['launch', 'product-demo'], 'its tags carry over, written as tags are');
  assert.equal(card.cover, true);
  assert.match(card.previews.light, /\/v1\/covers\/launch-film\//);
  assert.equal((await fetch(card.previews.light)).status, 200);
  const hot = (await (await fetch(`${url}/v1/packages?kind=project&sort=hot`)).json()).packages[0];
  assert.equal(hot.recent, 5, 'its opens per day carry over, so hot and rising rank it');
  // it is one library now: the old list no longer shows it, and the projects that could not move stay as they were
  // an older app's 发现项目 still gets a list, just without the moved ones
  const list = await fetch(`${url}/v1/projects?sort=hot`);
  assert.equal(list.status, 200);
  assert.deepEqual(
    (await list.json()).projects.map((p: { id: string }) => p.id),
    [lesson],
  );
  // its public snapshot stays (an older copy's media can still come; going back is redeploying the Worker before),
  // and its owner sees where it went
  const row = await env.DB.prepare(`SELECT published, package FROM projects WHERE id = ?`).bind(filmId).first<{ published: string; package: string }>();
  assert.ok(row?.published);
  assert.equal(row?.package, 'launch-film');
  const own = await (await fetch(`${url}/v1/projects/${filmId}`, { headers: { authorization: `Bearer ${ana}` } })).json();
  assert.deepEqual([own.public, own.package], [false, 'launch-film']);
  // nothing moves twice
  const again = await move();
  assert.deepEqual(again.moved, []);
  assert.deepEqual(
    again.skipped.map((s) => s.project),
    [lesson],
  );
});

test('the moved project opens as a new project, whole: its media fetched and checked, no chats', async () => {
  const other = tmpProject();
  const got = await run(other, 'hub_import', { name: 'launch-film' });
  await Promise.all(pending);
  assert.equal(got.opened, true);
  for (const rel of ['compositions/promo.json', 'media/music.mp3', 'media/app.webm', 'media/coffee.webp', 'TASTE.md'])
    assert.ok(fs.readFileSync(path.join(got.dir, rel)).equals(fs.readFileSync(path.join(film, rel))), rel);
  assert.ok(!fs.existsSync(path.join(got.dir, 'chats')) && !fs.existsSync(path.join(got.dir, 'history')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(got.dir, 'moga.json'), 'utf8')).from.package, 'launch-film');
  assert.ok(createContext(got.dir).project.compiled({ composition: 'promo' }));
});
