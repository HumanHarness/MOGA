// Auto sync (ops/cloud-sync.ts): the setting, a sync that saves, takes in another computer's save or stops at a
// conflict, and the loop serve and mcp run. Against the Worker in this process (hub/local.ts).
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { keepSynced } from '../ops/cloud-sync.ts';
import { REPO, tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000');

const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const write = (dir: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');

const laptop = tmpProject();
const projects = path.resolve(process.env.MOGA_HOME, 'projects');
let openedDesktop: string | undefined;

// A failed or filtered-out cloud_open must never turn a relative write into a write in the checkout.
function desktopProject(dir: string | undefined) {
  assert.ok(dir && path.isAbsolute(dir) && path.dirname(path.resolve(dir)) === projects, 'cloud_open did not open the test desktop');
  return dir;
}

test('without cloud_open the next sync cannot use the working directory', () => {
  for (const dir of [undefined, '', '.', process.cwd()]) assert.throws(() => desktopProject(dir), /cloud_open did not open the test desktop/);
});

test('auto sync is off until the person turns it on, and needs an account', async () => {
  delete process.env.MOGA_HUB_TOKEN;
  const s = await run(laptop, 'cloud_sync_status');
  assert.deepEqual({ auto: s.auto, signedIn: s.signedIn, project: s.project }, { auto: false, signedIn: false, project: null });
  assert.equal((await run(laptop, 'cloud_sync')).state, 'signed-out');
  process.env.MOGA_HUB_TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
  assert.deepEqual(await run(laptop, 'set_cloud_sync', { auto: true }), { auto: true });
  assert.equal((await run(laptop, 'cloud_sync_status')).auto, true);
});

test('a sync saves what changed here, and nothing when nothing did', async () => {
  const first = await run(laptop, 'cloud_sync');
  assert.equal(first.state, 'saved', 'the first sync makes the cloud project');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'current');
  write(laptop, 'notes.md', 'from the laptop');
  const second = await run(laptop, 'cloud_sync');
  assert.equal(second.state, 'saved');
  assert.notEqual(second.snapshot, first.snapshot);
  const s = await run(laptop, 'cloud_sync_status');
  assert.equal(s.snapshot, second.snapshot);
  assert.equal(s.last.state, 'saved');
  assert.equal(s.syncing, false, 'no sync is running once it answered');
});

test("another computer's save comes in when nothing changed here", async () => {
  const id = (await run(laptop, 'cloud_sync_status')).project;
  openedDesktop = (await run(laptop, 'cloud_open', { id, name: 'desktop' })).dir;
  const desktop = desktopProject(openedDesktop);
  write(desktop, 'notes.md', 'edited on the desktop');
  assert.equal((await run(desktop, 'cloud_sync')).state, 'saved');
  const r = await run(laptop, 'cloud_sync');
  assert.equal(r.state, 'pulled');
  assert.equal(read(laptop, 'notes.md'), 'edited on the desktop');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'current');
});

test('when both changed, a sync changes nothing and records a conflict; saving this one anyway settles it', async () => {
  const desktop = desktopProject(openedDesktop);
  write(desktop, 'notes.md', 'desktop again');
  await run(desktop, 'cloud_sync');
  write(laptop, 'notes.md', 'laptop meanwhile');
  const r = await run(laptop, 'cloud_sync');
  assert.equal(r.state, 'conflict');
  assert.ok(r.theirs, 'names the other computer’s save');
  assert.equal(read(laptop, 'notes.md'), 'laptop meanwhile', 'nothing here is overwritten');
  assert.equal((await run(laptop, 'cloud_sync_status')).last.state, 'conflict');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'conflict', 'and it stays so until the person settles it');
  await run(laptop, 'cloud_save', { force: true });
  assert.equal((await run(laptop, 'cloud_sync')).state, 'current');
  assert.equal((await run(desktop, 'cloud_sync')).state, 'pulled');
  assert.equal(read(desktop, 'notes.md'), 'laptop meanwhile');
});

test('version history only grows: lines made on both computers are all kept', async () => {
  const desktop = desktopProject(openedDesktop);
  const log = 'history/commits.jsonl';
  const before = fs.existsSync(path.join(laptop, log)) ? read(laptop, log) : '';
  write(desktop, log, before + '{"id":"from-desktop"}\n');
  write(desktop, 'notes.md', 'desktop, with a commit');
  await run(desktop, 'cloud_sync');
  write(laptop, log, before + '{"id":"from-laptop"}\n');
  const r = await run(laptop, 'cloud_sync');
  assert.equal(r.state, 'pulled', 'a change to the history alone is no conflict');
  const lines = read(laptop, log);
  assert.ok(lines.includes('from-desktop') && lines.includes('from-laptop'));
  assert.equal(read(laptop, 'notes.md'), 'desktop, with a commit');
  assert.equal((await run(desktop, 'cloud_sync')).state, 'pulled', 'and the laptop’s line went up for the desktop');
  assert.ok(read(desktop, log).includes('from-laptop'));
});

test('a file changed here to just what the other computer saved is no conflict: its save comes in', async () => {
  const desktop = desktopProject(openedDesktop);
  // both computers found a file moved by hand at its new place, and wrote the media table the same way
  write(desktop, 'notes.md', 'desktop, the table too');
  write(desktop, 'library/media.json', '{"pic":{"path":"media/sub/x.png","bytes":1,"hash":"a"}}\n');
  await run(desktop, 'cloud_sync');
  write(laptop, 'library/media.json', '{"pic":{"path":"media/sub/x.png","bytes":1,"hash":"a"}}\n');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'pulled');
  assert.equal(read(laptop, 'notes.md'), 'desktop, the table too');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'current');
  // and through cloud_pull
  write(desktop, 'notes.md', 'desktop, the table again');
  write(desktop, 'library/media.json', '{"pic":{"path":"media/y.png","bytes":1,"hash":"a"}}\n');
  await run(desktop, 'cloud_sync');
  write(laptop, 'library/media.json', '{"pic":{"path":"media/y.png","bytes":1,"hash":"a"}}\n');
  assert.deepEqual((await run(laptop, 'cloud_pull')).updated, ['notes.md']);
  // a file changed here to something else still stops it
  write(desktop, 'notes.md', 'desktop once more');
  await run(desktop, 'cloud_sync');
  write(laptop, 'library/media.json', '{"pic":{"path":"media/z.png","bytes":1,"hash":"a"}}\n');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'conflict');
  await run(laptop, 'cloud_save', { force: true });
  assert.equal((await run(desktop, 'cloud_sync')).state, 'pulled');
});

test('the loop serve runs saves a change by itself, and stops when auto sync is off', async () => {
  const desktop = desktopProject(openedDesktop);
  write(laptop, 'notes.md', 'saved by the loop');
  const stop = keepSynced(() => [laptop]);
  for (let i = 0; i < 100 && (await run(laptop, 'cloud_sync_status')).last.state !== 'saved'; i++) await new Promise((r) => setTimeout(r, 50));
  stop();
  assert.equal((await run(laptop, 'cloud_sync_status')).last.state, 'saved');
  await run(laptop, 'set_cloud_sync', { auto: false });
  write(laptop, 'notes.md', 'not synced');
  const again = keepSynced(() => [laptop]);
  await new Promise((r) => setTimeout(r, 300));
  again();
  assert.equal((await run(laptop, 'cloud_sync_status')).last.state, 'saved');
  assert.equal((await run(desktop, 'cloud_sync')).state, 'pulled');
  assert.equal(read(desktop, 'notes.md'), 'saved by the loop');
});

test('live sync on saves a project to the cloud first, and its cloud project is its room; a cloud project stays live', async () => {
  process.env.MOGA_HUB_TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
  const p = tmpProject();
  const steps: string[] = [];
  const on = await registry.run('live_sync', { on: true, fresh: true }, { ...createContext(p), progress: (s: { message: string }) => steps.push(s.message) });
  const s = await run(p, 'cloud_sync_status');
  assert.match(s.project, /^pj/);
  assert.deepEqual(on, { room: s.project, state: 'on' }, 'the room is the cloud project, so cloud_open elsewhere and live sync there joins it');
  assert.ok(s.snapshot, 'uploaded once');
  assert.equal(s.liveSync.room, s.project);
  await assert.rejects(run(p, 'live_sync', { on: false }), /always live-synced/);
  assert.notEqual((await run(p, 'live_sync_status')).state, 'off');
  // a project never saved to the cloud is not synced, and has nothing to turn off
  const local = tmpProject();
  assert.deepEqual(await run(local, 'live_sync_status'), { state: 'off' });
  assert.deepEqual(await run(local, 'live_sync', { on: false }), { state: 'off' });
});

test('every cloud project is live: one saved to the cloud (or opened from it) syncs with its own room, with no switch', async () => {
  process.env.MOGA_HUB_TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
  const p = tmpProject();
  await run(p, 'cloud_save');
  const s = await run(p, 'cloud_sync_status');
  assert.equal(s.liveSync.room, s.project);
  assert.equal('live' in s, false, 'no setting for every project any more');
});

test('CLI auto sync saves edits and Hub imports before exit, without saving for local output or a cloud pull', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cli-'));
  write(dir, 'moga.json', JSON.stringify({ name: 'CLI', lang: 'zh' }));
  process.env.MOGA_HUB_TOKEN = 'mh_user_cli.' + '1'.repeat(64);
  await seedPerson(env, 'user_cli', 'CLI', null);
  await seedSession(env, 'user_cli', process.env.MOGA_HUB_TOKEN);
  const cli = (name: string, input: Record<string, unknown> = {}) =>
    promisify(execFile)(process.execPath, ['cli/moga.ts', name, '--project', dir, '--input', JSON.stringify(input)], {
      cwd: REPO,
      env: { ...process.env, MOGA_ANALYTICS: '0', NO_PROXY: '127.0.0.1' },
    });
  const status = () => run(dir, 'cloud_sync_status');
  const edit = (lang: string) => cli('put_strings', { lang, strings: { 你好: 'Hello' } });
  await run(dir, 'set_cloud_sync', { auto: false });
  await edit('en');
  assert.equal((await status()).project, null);
  await cli('set_cloud_sync', { auto: true });
  assert.equal((await status()).project, null, 'turning on auto sync only changes the setting');
  await assert.rejects(edit('zh'), /source language/);
  await cli('pack_project');
  assert.equal((await status()).project, null, 'a failed edit and an export under out/ leave the project local');

  await edit('fr');
  const first = await status();
  assert.equal(first.last?.state, 'saved');
  await cli('project_settings', { about: 'A project setting' });
  const second = await status();
  assert.notEqual(second.snapshot, first.snapshot);
  await cli('cloud_pull');
  assert.deepEqual((await status()).last, second.last, 'no automatic sync after an explicit cloud operation');

  const author = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-author-'));
  write(author, 'moga.json', '{}');
  write(author, 'components/cli-tile/component.js', 'export default class extends HTMLElement { renderAt() {} }');
  write(author, 'components/cli-tile/schema.json', '{"title":"Tile","properties":{}}');
  await run(author, 'hub_publish', { name: 'cli-tile', tag: 'cli-tile', version: '1.0.0', preview: false });
  await cli('hub_import', { name: 'cli-tile' });
  const opened = await run(dir, 'cloud_open', { id: first.project, name: 'from-cli' });
  assert.equal(JSON.parse(read(opened.dir, 'locales/fr.json')).你好, 'Hello');
  assert.equal(JSON.parse(read(opened.dir, 'moga.json')).about, 'A project setting');
  assert.equal(read(opened.dir, 'components/cli-tile/component.js'), read(author, 'components/cli-tile/component.js'));

  await cli('cloud_delete', { id: first.project });
  assert.equal((await status()).project, null, 'deleting the cloud project does not immediately recreate it');
  const local = await run(dir, 'open_project', { dir });
  await cli('delete_project', { id: local.id, close: true, trash: false });
  assert.equal(fs.existsSync(dir), false, 'a final presence report must not recreate the deleted project folder');
});
