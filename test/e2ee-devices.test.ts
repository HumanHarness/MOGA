// An end-to-end encrypted project's cloud saves across devices and accounts (ops/seal.ts, docs/decisions/sync.md#e2ee):
// a new device without the key, one holding another key, a legitimate recovery, signing out and in again (which brings
// no key), a device with no recovery key at all, and saves, pulls and links refused while locked without touching the
// cloud's snapshot. Each device is a MOGA home of its own and every project is a throwaway: no real key is read or removed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, rooms, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { projectInfo, bindingOf, type OwnCard } from '../ops/cloud.ts';
import { saveSession } from '../ops/hub-session.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { addSink, type Entry } from '../core/log.ts';
import { adopt, type LiveSync } from '../ops/live-sync.ts';
import { tmpProject } from './helpers.ts';

const homes = { laptop: '', desktop: '', fresh: '', other: '' };
for (const k of Object.keys(homes) as (keyof typeof homes)[]) homes[k] = fs.mkdtempSync(path.join(os.tmpdir(), `moga-${k}-`));
const as = (h: keyof typeof homes) => (process.env.MOGA_HOME = homes[h]);
as('laptop');
delete process.env.MOGA_HUB_TOKEN;
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
/** What a test says a project's room holds now (Room /view), as a copy joined with it on another device left it. */
const views = new Map<string, unknown>();
env.ROOMS = rooms((name) => {
  const v = views.get(name);
  if (v instanceof Error) throw v;
  return v ?? null;
}, env);
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());
await seedPerson(env, 'user_ana', 'Ana', null);
const tokens: string[] = [];
/** Signs this device in as Ana with a new session, as hub_sign_in_check does. */
async function signIn() {
  const t = `mh_user_ana.${crypto.randomBytes(32).toString('hex')}`;
  await seedSession(env, 'user_ana', t);
  tokens.push(t);
  saveSession({ hub: url, token: t, user: { id: 'user_ana', name: 'Ana' } });
}
for (const h of ['laptop', 'desktop', 'fresh', 'other'] as const) {
  as(h);
  await signIn();
}
as('laptop');

const log: Entry[] = [];
after(addSink((e) => log.push(e), 'debug'));

const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const write = (dir: string, rel: string, bytes: string | Uint8Array) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), bytes);
};
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
const hashes = (dir: string, rels: string[]) => Object.fromEntries(rels.map((r) => [r, sha(fs.readFileSync(path.join(dir, r)))]));
const projectsDir = (h: keyof typeof homes) => path.join(homes[h], 'projects');
const opened = (h: keyof typeof homes) => (fs.existsSync(projectsDir(h)) ? fs.readdirSync(projectsDir(h)) : []);
const latest = async (id: string) => ((await projectInfo(id)) as OwnCard).latest;

/** A room holding `dir`'s files as they are now (moga.json as given), newer than any save. */
const roomHolding = (dir: string, config?: unknown) => ({
  rev: 3,
  at: new Date(Date.now() + 60_000).toISOString(),
  files: { 'moga.json': config ?? JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) },
});

const laptop = tmpProject();
const footage = crypto.randomBytes(150_000);
const note = 'a private note only Ana reads';
const FILES = ['media/footage.bin', 'notes.md'];
let recovery = '';
let cloud = '';

test('the laptop seals its project and saves it', async () => {
  recovery = (await run(laptop, 'e2ee_setup')).recovery_key;
  await run(laptop, 'e2ee_project', { on: true });
  write(laptop, 'media/footage.bin', footage);
  write(laptop, 'notes.md', note);
  cloud = (await run(laptop, 'cloud_save')).project;
});

test('a new device without the key: opening is refused and leaves no folder, and signing in did not bring a key', async () => {
  as('fresh');
  try {
    const st = await run(laptop, 'e2ee_status');
    assert.equal(st.device, null, 'signed in, and still no key: an account is not a key');
    assert.deepEqual(st.project, { encrypted: true, key: st.project.key, unlocked: false });
    await assert.rejects(run(laptop, 'cloud_open', { id: cloud }), /e2ee_unlock/);
    assert.deepEqual(opened('fresh'), [], 'no half-open folder left behind');
  } finally {
    as('laptop');
  }
});

test('a device holding another key is refused too, and takes the right one only when told to replace it', async () => {
  as('other');
  try {
    await run(laptop, 'e2ee_setup'); // this device's own key, for its own projects
    await assert.rejects(run(laptop, 'cloud_open', { id: cloud }), /another key/);
    assert.deepEqual(opened('other'), []);
    await assert.rejects(run(laptop, 'e2ee_unlock', { recovery_key: recovery }), /pass replace/);
    await run(laptop, 'e2ee_unlock', { recovery_key: recovery, replace: true });
    const o = await run(laptop, 'cloud_open', { id: cloud });
    assert.deepEqual(hashes(o.dir, FILES), hashes(laptop, FILES), 'opened whole, the same bytes');
  } finally {
    as('laptop');
  }
});

let desktopDir = '';
test('recovery on another device opens the same bytes', async () => {
  as('desktop');
  try {
    assert.ok((await run(laptop, 'e2ee_unlock', { recovery_key: recovery })).key);
    desktopDir = (await run(laptop, 'cloud_open', { id: cloud })).dir;
    assert.deepEqual(hashes(desktopDir, FILES), hashes(laptop, FILES));
  } finally {
    as('laptop');
  }
});

test('signing out and in again keeps the key on the device and is no recovery of a lost one', async () => {
  as('desktop');
  try {
    await run(desktopDir, 'hub_sign_out');
    assert.ok((await run(desktopDir, 'e2ee_status')).project.unlocked, 'signing out leaves the key: it is the device’s, not the session’s');
    await signIn();
    // the key lost (the device's MOGA home), a new sign-in does not bring it back
    fs.renameSync(path.join(homes.desktop, 'e2ee.json'), path.join(homes.desktop, 'e2ee.json.aside'));
    await run(desktopDir, 'hub_sign_out');
    await signIn();
    assert.equal((await run(desktopDir, 'e2ee_status')).device, null);
    assert.equal((await run(desktopDir, 'e2ee_status')).project.unlocked, false);
  } finally {
    as('laptop');
  }
});

test('while locked, a save and a pull are refused and change neither the cloud’s snapshot nor the folder', async () => {
  as('desktop');
  try {
    const before = await latest(cloud);
    const here = hashes(desktopDir, FILES);
    write(desktopDir, 'notes.md', 'written while locked');
    await assert.rejects(run(desktopDir, 'cloud_save'), /e2ee_unlock/);
    await assert.rejects(run(desktopDir, 'cloud_save', { force: true }), /e2ee_unlock/);
    assert.equal(await latest(cloud), before, 'the cloud’s newest snapshot is the one it had');
    assert.equal(bindingOf(desktopDir)?.base, before);
    // the laptop saves meanwhile; the locked desktop cannot take it in, and its folder stays as it was
    as('laptop');
    write(laptop, 'media/footage.bin', crypto.randomBytes(160_000));
    const newer = (await run(laptop, 'cloud_save')).snapshot;
    as('desktop');
    write(desktopDir, 'notes.md', fs.readFileSync(path.join(laptop, 'notes.md'))); // back to the base: only theirs changed
    await assert.rejects(run(desktopDir, 'cloud_pull'), /e2ee_unlock/);
    assert.deepEqual(hashes(desktopDir, FILES), here, 'nothing written, nothing emptied');
    assert.notEqual(bindingOf(desktopDir)?.base, newer, 'and it does not count as pulled');
    // with the recovery key again: the pull brings the laptop's save, byte for byte
    await run(desktopDir, 'e2ee_unlock', { recovery_key: recovery });
    const pulled = await run(desktopDir, 'cloud_pull');
    assert.deepEqual(pulled.updated, ['media/footage.bin']);
    assert.deepEqual(hashes(desktopDir, FILES), hashes(laptop, FILES));
    assert.equal(await latest(cloud), newer);
  } finally {
    as('laptop');
  }
});

test('no recovery material: a device with neither key nor recovery key never opens it, and says how', async () => {
  as('fresh');
  try {
    await assert.rejects(run(laptop, 'e2ee_unlock', { recovery_key: 'X'.repeat(55) }), /mistyped|55 letters/);
    await assert.rejects(run(laptop, 'cloud_open', { id: cloud }), (e: Error) => /recovery code/.test(e.message) && !e.message.includes(homes.fresh));
    assert.deepEqual(opened('fresh'), []);
  } finally {
    as('laptop');
  }
});

test('a public link of a sealed project is refused, named by the open folder or by its own cloud id', async () => {
  await assert.rejects(run(laptop, 'cloud_share'), /end-to-end encrypted/);
  await assert.rejects(run(laptop, 'cloud_share', { id: cloud }), /end-to-end encrypted \(as a folder here bound to it says\)/);
});

test('named by its cloud id from another folder, a sealed project is refused too, and one nothing here can read is not shared', async () => {
  // a plain project open, the sealed one named by id: its newest cloud save's moga.json says it is sealed
  const plain = tmpProject();
  await assert.rejects(run(plain, 'cloud_share', { id: cloud }), /end-to-end encrypted \(as its newest cloud save says\)/);
  // a cloud project with no save and no folder here: nothing says whether it is sealed, so no link
  const made = await fetch(`${url}/v1/projects`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens[0]}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Unread' }),
  });
  const id = ((await made.json()) as { id: string }).id;
  await assert.rejects(run(plain, 'cloud_share', { id }), /cannot tell whether/);
});

test('named by its cloud id, a folder here joined with its room now says more than an older cloud save', async () => {
  // turned off here, where the copy is joined with its room (so the room has it so); the newest save still sealed
  await run(laptop, 'e2ee_project', { on: false });
  const forget = adopt(laptop, { status: () => ({ state: 'live' }) } as unknown as LiveSync);
  views.set(cloud, roomHolding(laptop));
  try {
    const link = await run(laptop, 'cloud_share', { id: cloud });
    assert.match(link.url, /\/s\/sh_/);
    await run(laptop, 'cloud_unshare', { id: cloud });
  } finally {
    forget();
    views.delete(cloud);
    await run(laptop, 'e2ee_project', { on: true });
  }
});

test('named by its cloud id, a folder bound to it but not syncing now never says less than its newest save', async () => {
  // a folder not opened since the project was sealed elsewhere: its moga.json is older than the save's
  await run(laptop, 'e2ee_project', { on: false });
  try {
    await assert.rejects(run(laptop, 'cloud_share', { id: cloud }), /end-to-end encrypted \(as its newest cloud save says\)/);
  } finally {
    await run(laptop, 'e2ee_project', { on: true });
  }
});

test('named by its cloud id, a project its room says is sealed is refused, though its newest save and a stale folder here say not', async () => {
  // another device joined with the room turned encryption on (e2ee_project writes moga.json, which reaches the room and
  // makes no save); here the folder bound to it is not syncing and still has the plain moga.json it was saved with
  const stale = tmpProject();
  const id = (await run(stale, 'cloud_save')).project;
  const config = JSON.parse(fs.readFileSync(path.join(stale, 'moga.json'), 'utf8'));
  views.set(id, roomHolding(stale, { ...config, e2ee: { key: 'k1', salt: '00' } }));
  try {
    await assert.rejects(run(stale, 'cloud_share', { id }), /end-to-end encrypted \(as its room says\)/);
    await assert.rejects(run(tmpProject(), 'cloud_share', { id }), /end-to-end encrypted \(as its room says\)/);
    await assert.rejects(run(stale, 'cloud_share'), /end-to-end encrypted \(as its room says\)/);
    assert.equal((await run(stale, 'cloud_share_info')).shared, false, 'no link was made');
    // a room that does not answer says nothing either way: no link
    views.set(id, new Error('the room is down'));
    await assert.rejects(run(stale, 'cloud_share', { id }), /cannot tell whether/);
    // the room says it is plain again: shared
    views.set(id, roomHolding(stale, config));
    assert.match((await run(stale, 'cloud_share', { id })).url, /\/s\/sh_/);
    await run(stale, 'cloud_unshare', { id });
  } finally {
    views.delete(id);
  }
});

test('the log holds no key, recovery key, session, plaintext or private folder', () => {
  const text = JSON.stringify(log);
  for (const s of [recovery, recovery.replace(/-/g, ''), note, ...tokens, ...Object.values(homes), laptop])
    assert.ok(!text.includes(s), 'a secret, plaintext or private path in the log');
  for (const h of Object.values(homes)) {
    const k = path.join(h, 'e2ee.json');
    if (fs.existsSync(k)) {
      // Windows has no such modes: there the person's own folder keeps others out
      if (process.platform !== 'win32') assert.equal(fs.statSync(k).mode & 0o077, 0, 'the key file is the person’s alone');
      assert.ok(!text.includes(JSON.parse(fs.readFileSync(k, 'utf8')).secret));
    }
  }
});
