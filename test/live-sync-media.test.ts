// Live sync's media (docs/decisions/sync.md#media): a file's bytes go up to the Hub's chunks before the change that
// points at them, another copy fetches them and puts them in place whole, a deleted file's chunks are kept 30 days
// outside the quota, and a full space stops the upload and says so. Two copies (LiveSync) joined by a RoomCore in
// memory, against the Hub's Worker in this process (hub/local.ts) for the chunks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { joinedAs, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { exportScopes, keepRoomBytes, spaceUsed as usage } from '../hub/space.ts';
import type { Applied, Files } from '../core/sync-patch.ts';
import { LiveSync, type MediaMover, type Socket } from '../ops/live-sync.ts';
import { fetchBytes, uploadFile } from '../ops/cloud.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
process.env.MOGA_HUB_TOKEN = 'mh_ana';
after(() => server.close());
const t = new Date().toISOString();
await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES ('user_ana', 'Ana', ?, ?)`).bind(t, t).run();
await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, 'user_ana', ?, ?)`)
  .bind(crypto.createHash('sha256').update('mh_ana').digest('hex'), t, t)
  .run();
const made = await fetch(`${url}/v1/projects`, {
  method: 'POST',
  headers: { authorization: 'Bearer mh_ana', 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Synced' }),
});
const ROOM = ((await made.json()) as { id: string }).id;

const tick = () => new Promise((r) => setTimeout(r, 5));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 400 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

/** The room in memory, keeping its media's chunks in the Hub's table as the Durable Object does. */
function memoryRoom() {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  let log: Applied[] = [];
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log.push(structuredClone(applied));
    },
    since: async (rev) => log.filter((a) => a.rev > rev),
    bytes: (added, gone) => keepRoomBytes(env, ROOM, added, gone),
  });
  const joined = new Set<Socket>();
  let chain = Promise.resolve();
  let n = 0;
  return (): Socket => {
    const id = `c${++n}`;
    let name = id;
    const s: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      close: () => void joined.delete(s),
      send: (text) => {
        const m = JSON.parse(text) as ToRoom;
        chain = chain.then(async () => {
          const out = await core.receive(m.t === 'hello' ? id : name, { id: 'user_ana', admin: false }, m);
          if (m.t === 'hello') name = joinedAs(out) ?? id;
          if (m.t === 'hello') joined.add(s);
          for (const { to, msg } of out)
            for (const x of to === 'all' ? [...joined] : [s]) setTimeout(() => x.onmessage?.({ data: JSON.stringify(msg satisfies FromRoom) }), 0);
        });
      },
    };
    setTimeout(() => s.onopen?.(), 0);
    return s;
  };
}

const media: MediaMover = {
  upload: (abs, rel, f, progress) => uploadFile(abs, rel, f, { progress: (p) => progress(p.done, p.total ?? f.size) }).then(() => {}),
  fetch: (rel, f) => fetchBytes(ROOM, rel, f),
};
function project(files: Record<string, string | Buffer>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-media-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), v);
  }
  return dir;
}
const connect = memoryRoom();
const one = new LiveSync(project({ 'moga.json': '{"name":"P"}\n' }), ROOM, { token: () => 'x', connect, gather: 0, media }).start();
await until(() => one.status().state === 'live', 'the first copy starts the room');
const two = new LiveSync(project({}), ROOM, { token: () => 'x', connect, gather: 0, media }).start();
await until(() => two.status().state === 'live', 'the second joins');
after(() => {
  one.stop();
  two.stop();
});
const clip = crypto.randomBytes(300_000);
const write = (s: LiveSync, f: string, b: Buffer) => {
  fs.mkdirSync(path.dirname(path.join(s.dir, f)), { recursive: true });
  fs.writeFileSync(path.join(s.dir, f), b);
  s.noteWrite(path.join(s.dir, f));
};
const has = (s: LiveSync, f: string) => fs.existsSync(path.join(s.dir, f));
/** The chunks the owner's space keeps for the room's files now, and how many spaces D1 says hold one. */
const roomChunks = async () => (await exportScopes(env, 'user_ana', [`r:${ROOM}`]))[`r:${ROOM}`] ?? [];
const holders = async (hash: string) => (await env.DB.prepare(`SELECT spaces FROM chunks WHERE hash = ?`).bind(hash).first<{ spaces: number }>())?.spaces;

test('a file added in one copy is uploaded, then fetched by the other and put in place whole', async () => {
  write(one, 'media/clip.mp4', clip);
  await until(() => has(two, 'media/clip.mp4'), 'the other copy has the file');
  await two.idle();
  assert.ok(fs.readFileSync(path.join(two.dir, 'media/clip.mp4')).equals(clip));
  assert.equal(two.status().fetching, undefined);
  assert.ok(!fs.readdirSync(path.join(two.dir, 'media')).some((f) => f.endsWith('.partial')));
  const rows = await roomChunks();
  assert.equal(rows.length, 1);
  assert.equal(await holders(rows[0]!.hash), 1, 'D1 counts the one space holding it');
  assert.ok((await usage(env, 'user_ana')) >= clip.length, "the room's media counts in the owner's space");
});

test('the same file sent again sends no chunk: an upload cut off resumes at the next one', async () => {
  const f = { size: clip.length, sha256: '', chunks: [] as string[] };
  const { hashFile } = await import('../ops/cloud.ts');
  Object.assign(f, hashFile(path.join(one.dir, 'media/clip.mp4'), 'media/clip.mp4', {}));
  assert.deepEqual(await uploadFile(path.join(one.dir, 'media/clip.mp4'), 'media/clip.mp4', f), { sent: 0, bytes: 0 });
});

test('a deleted file goes in every copy; its chunks are kept 30 days outside the quota, still readable', async () => {
  const before = await usage(env, 'user_ana');
  const [kept] = await roomChunks();
  fs.rmSync(path.join(one.dir, 'media/clip.mp4'));
  one.noteWrite(path.join(one.dir, 'media/clip.mp4'));
  await until(() => !has(two, 'media/clip.mp4'), 'gone in the other copy');
  assert.equal((await roomChunks()).length, 0, 'no file of the room points at it');
  assert.equal(await holders(kept!.hash), 1, 'still held: the sweep leaves it');
  assert.equal(await usage(env, 'user_ana'), before - clip.length, 'outside the quota');
  const r = await fetch(`${url}/v1/chunks/${kept!.hash}?project=${ROOM}`, { headers: { authorization: 'Bearer mh_ana' } });
  assert.equal(r.status, 200, 'the owner can still bring it back');
});

test('a full space stops the upload, says so, and sends nothing the other copy could not fetch', async () => {
  await env.DB.prepare(`UPDATE users SET quota = 0 WHERE id = 'user_ana'`).run();
  write(one, 'media/big.mp4', crypto.randomBytes(50_000));
  await until(() => one.status().full === 'media/big.mp4', 'says the space is full');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(has(two, 'media/big.mp4'), false);
  await env.DB.prepare(`UPDATE users SET quota = NULL WHERE id = 'user_ana'`).run();
});

test("an edit does not wait on a large file's upload: the other copy has the edit, shows the file coming from that device, then gets it", async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const slow: MediaMover = {
    ...media,
    upload: async (abs, rel, f, progress) => {
      progress(f.size / 2, f.size);
      await gate;
      await media.upload(abs, rel, f, progress);
    },
  };
  const mac = new LiveSync(project({}), ROOM, { token: () => 'x', connect, gather: 0, media: slow, device: { id: 'mac', name: 'MacBook' } }).start();
  await until(() => mac.status().state === 'live' && has(mac, 'moga.json'), 'a third copy joins');
  const film = crypto.randomBytes(200_000);
  fs.mkdirSync(path.join(mac.dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(mac.dir, 'compositions/c.json'), '{"uses":"media/film.mp4"}\n');
  write(mac, 'media/film.mp4', film);
  mac.noteWrite(path.join(mac.dir, 'compositions/c.json'));
  await until(() => has(two, 'compositions/c.json'), 'the edit came ahead of the file');
  await until(() => !!two.status().incoming?.['media/film.mp4'], "the file's upload is heard");
  assert.equal(has(two, 'media/film.mp4'), false);
  assert.deepEqual(two.status().incoming?.['media/film.mp4'], { done: film.length / 2, total: film.length, name: 'MacBook' });
  open();
  await until(() => has(two, 'media/film.mp4'), 'then the file');
  await two.idle();
  assert.ok(fs.readFileSync(path.join(two.dir, 'media/film.mp4')).equals(film));
  assert.equal(two.status().incoming, undefined);
  mac.stop();
});

test('a lazy copy (the web version) leaves media in the cloud, never takes them for deleted, and brings one when asked', async () => {
  const late = crypto.randomBytes(120_000);
  write(one, 'media/late.mp4', late);
  await until(() => has(two, 'media/late.mp4'), 'a file every copy has');
  const commits: unknown[] = [];
  const tab = new LiveSync(project({}), ROOM, {
    token: () => 'x',
    connect,
    gather: 0,
    media: { ...media, lazy: true },
    commit: (f) => commits.push(f),
  }).start();
  await until(() => tab.status().state === 'live' && has(tab, 'moga.json'), 'the tab joins');
  await tab.idle();
  assert.equal(has(tab, 'media/late.mp4'), false, 'not fetched');
  assert.equal(tab.status().away?.['media/late.mp4'], late.length);
  // an edit in the tab sends the edit, not the media's removal
  fs.writeFileSync(path.join(tab.dir, 'moga.json'), '{"name":"Q"}\n');
  tab.noteWrite(path.join(tab.dir, 'moga.json'));
  await until(() => fs.readFileSync(path.join(one.dir, 'moga.json'), 'utf8').includes('"Q"'), 'the edit arrives');
  assert.ok(has(one, 'media/late.mp4'), 'the media stays everywhere');
  const before = commits.length;
  assert.equal(await tab.bring('media/late.mp4'), true);
  assert.ok(fs.readFileSync(path.join(tab.dir, 'media/late.mp4')).equals(late));
  assert.equal(tab.status().away?.['media/late.mp4'], undefined);
  assert.equal(commits.length, before, 'a file brought changes nothing in the project');
  tab.stop();
});
