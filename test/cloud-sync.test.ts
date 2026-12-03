// Auto sync (ops/cloud-sync.ts): the setting, a sync that saves, takes in another computer's save or stops at a
// conflict, and the loop serve and mcp run. Against the Worker in this process (hub/local.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { keepSynced } from '../ops/cloud-sync.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const t = new Date().toISOString();
await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES ('user_ana', 'Ana', ?, ?)`).bind(t, t).run();
await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, 'user_ana', ?, ?)`)
  .bind(crypto.createHash('sha256').update('mh_ana').digest('hex'), t, t)
  .run();

const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const write = (dir: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');

const laptop = tmpProject();
let desktop = '';

test('auto sync is off until the person turns it on, and needs an account', async () => {
  delete process.env.MOGA_HUB_TOKEN;
  const s = await run(laptop, 'cloud_sync_status');
  assert.deepEqual({ auto: s.auto, signedIn: s.signedIn, project: s.project }, { auto: false, signedIn: false, project: null });
  assert.equal((await run(laptop, 'cloud_sync')).state, 'signed-out');
  process.env.MOGA_HUB_TOKEN = 'mh_ana';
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
  desktop = (await run(laptop, 'cloud_open', { id, name: 'desktop' })).dir;
  write(desktop, 'notes.md', 'edited on the desktop');
  assert.equal((await run(desktop, 'cloud_sync')).state, 'saved');
  const r = await run(laptop, 'cloud_sync');
  assert.equal(r.state, 'pulled');
  assert.equal(read(laptop, 'notes.md'), 'edited on the desktop');
  assert.equal((await run(laptop, 'cloud_sync')).state, 'current');
});

test('when both changed, a sync changes nothing and records a conflict; saving this one anyway settles it', async () => {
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

test('the loop serve runs saves a change by itself, and stops when auto sync is off', async () => {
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
