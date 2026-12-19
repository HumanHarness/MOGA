// Live sync's media in an end-to-end encrypted project (ops/seal.ts, docs/decisions/sync.md#e2ee): a copy sends a
// file's chunks sealed, the room points at the sealed chunks, and another copy holding the key opens them and puts
// the file in place whole, while R2 never holds a readable byte of it. Two copies (LiveSync) joined by a RoomCore in
// memory, against the Hub's Worker in this process (hub/local.ts), as live-sync-media.test.ts.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { joinedAs, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { exportScopes, keepRoomBytes } from '../hub/space.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { isBytes, type Applied, type Files } from '../core/sync-patch.ts';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { hubMedia } from '../ops/live-sync.ts';
import { setUpload } from '../ops/media-ids.ts';
import * as seal from '../ops/seal.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret', HUB_DATA_KEY: 'k'.repeat(40) }; // end-to-end sealed chunks are sealed again at rest
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
const TOKEN = `mh_user_ana.${'0'.repeat(64)}`;
process.env.MOGA_HUB_TOKEN = TOKEN;
after(() => server.close());
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', TOKEN);
const made = await fetch(`${url}/v1/projects`, {
  method: 'POST',
  headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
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
    bytes: (added, gone) => keepRoomBytes(env, ROOM, 'user_ana', added, gone),
  });
  const joined = new Set<Socket>();
  let chain = Promise.resolve();
  let n = 0;
  // files: the project as the room has it now
  const connect = (): Socket => {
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
  return Object.assign(connect, { files: () => saved.files });
}

/** Each copy's mover as the app builds it (ops/live-sync.ts): room in the space first (sync.md#media-quota), a
 * refusal written on the file's entry so the other copies say where it is, then the chunks. */
const mover = (s: () => LiveSync, dir: string) =>
  hubMedia(
    ROOM,
    async (rel, u) => {
      if (setUpload(s().dir, rel, u)) s().noteWrite(path.join(s().dir, 'library', 'media.json'));
    },
    false,
    undefined,
    dir,
  );
function project(files: Record<string, string | Buffer>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-media-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), v);
  }
  return dir;
}
const key = seal.newAccountKey();
seal.saveDeviceKey(key);
const config = JSON.stringify({ name: 'P', e2ee: { key: seal.fingerprint(key), salt: '00112233445566778899aabbccddeeff' } }) + '\n';
const connect = memoryRoom();
const oneDir = project({ 'moga.json': config });
const one: LiveSync = new LiveSync(oneDir, ROOM, { token: () => 'x', connect, gather: 0, media: mover(() => one, oneDir) }).start();
await until(() => one.status().state === 'live', 'the first copy starts the room');
const twoDir = project({});
const two: LiveSync = new LiveSync(twoDir, ROOM, { token: () => 'x', connect, gather: 0, media: mover(() => two, twoDir) }).start();
await until(() => two.status().state === 'live', 'the second joins');
await until(() => fs.existsSync(path.join(twoDir, 'moga.json')), 'the second has moga.json, which says how media is sealed');
after(() => {
  one.stop();
  two.stop();
});

test('a file added in one copy goes up sealed, and the other copy opens it and puts it in place whole', async () => {
  const clip = crypto.randomBytes(300_000);
  fs.mkdirSync(path.join(oneDir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(oneDir, 'media/clip.mp4'), clip);
  one.noteWrite(path.join(oneDir, 'media/clip.mp4'));
  await until(() => fs.existsSync(path.join(twoDir, 'media/clip.mp4')), 'the other copy has the file');
  await two.idle();
  assert.ok(fs.readFileSync(path.join(twoDir, 'media/clip.mp4')).equals(clip));
  const all = Buffer.concat(await Promise.all(bucket.keys().map(async (k) => Buffer.from(await (await bucket.get(k))!.arrayBuffer()))));
  assert.ok(!all.includes(clip.subarray(1000, 1064)), 'R2 holds none of its bytes readable');
  const held = ((await exportScopes(env, 'user_ana', [`r:${ROOM}`]))[`r:${ROOM}`] ?? []).map((r) => r.hash);
  assert.equal(held.length, 1);
  assert.notEqual(held[0], 'sha256-' + crypto.createHash('sha256').update(clip).digest('hex'), 'the room points at the sealed chunk, not the plain piece');
});

// ——— encryption turned on or off while a copy holds a file's earlier pointer rather than its bytes (live-copy.ts
// writeLocal): the room's new chunks name the same bytes, and only bytes on disk are already the ones wanted ———
const plain = JSON.stringify({ name: 'P' }) + '\n';
const keyFile = path.join(process.env.MOGA_HOME!, 'e2ee.json');
const X = 'media/x.bin';
const others: LiveSync[] = [];
after(() => others.forEach((s) => s.stop()));
/** A copy joined to a room; before runs ahead of each fetch (to hold one). */
function joined(connect: Room, dir: string, o: { lazy?: boolean; before?: () => Promise<void> } = {}) {
  const m = mover(() => s, dir);
  const s: LiveSync = new LiveSync(dir, ROOM, {
    token: () => 'x',
    connect,
    gather: 0,
    media: {
      ...m,
      lazy: o.lazy,
      fetch: async (rel, f, p) => {
        await o.before?.();
        return m.fetch(rel, f, p);
      },
    },
  }).start();
  others.push(s);
  return s;
}
const has = (dir: string, rel: string, bytes: Buffer) => fs.existsSync(path.join(dir, rel)) && fs.readFileSync(path.join(dir, rel)).equals(bytes);
type Room = ReturnType<typeof memoryRoom>;
const chunks = (room: Room) => {
  const v = room.files()[X];
  return isBytes(v) ? v.$bytes.chunks.join() : undefined;
};
/** Turns the project's encryption on or off in copy s, its file x sent again, then writes a note the room applies after
 * both: once another copy has the note, it has heard x's new chunks. */
async function turn(s: LiveSync, room: Room, to: string, note: string) {
  const was = chunks(room);
  fs.writeFileSync(path.join(s.dir, 'moga.json'), to);
  s.noteWrite(path.join(s.dir, 'moga.json'));
  s.noteWrite(path.join(s.dir, X));
  await until(() => chunks(room) !== was, 'the room names x by its new chunks');
  fs.mkdirSync(path.join(s.dir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(s.dir, NOTE), JSON.stringify({ note }) + '\n');
  s.noteWrite(path.join(s.dir, NOTE));
}
const NOTE = 'locales/en.json';
const heard = (dir: string, note: string) => fs.existsSync(path.join(dir, NOTE)) && JSON.parse(fs.readFileSync(path.join(dir, NOTE), 'utf8')).note === note;

test('turned on while a file is on its way to a copy, the copy fetches the sealed chunks and puts the file in place', async () => {
  const connect = memoryRoom();
  const bytes = crypto.randomBytes(80_000);
  const a = joined(connect, project({ 'moga.json': plain, [X]: bytes }));
  await until(() => !!chunks(connect), 'x is in the room');
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const bDir = project({});
  const b = joined(connect, bDir, { before: () => gate });
  await until(() => !!b.status().fetching?.[X], 'x is on its way to b, plain');
  await turn(a, connect, config, 'sealed');
  await until(() => heard(bDir, 'sealed'), 'b hears x sealed');
  open();
  // before, b kept its plain pointer: that fetch came, no longer the room's, and x was never written
  await until(() => has(bDir, X, bytes) && !b.status().fetching, 'x is in place at b');
});

test('turned off while a copy without the key waits for a sealed file, the copy fetches it plain', async () => {
  const connect = memoryRoom();
  const bytes = crypto.randomBytes(80_000);
  const a = joined(connect, project({ 'moga.json': config, [X]: bytes }));
  await until(() => !!chunks(connect), 'x is in the room, sealed');
  fs.renameSync(keyFile, keyFile + '.aside');
  try {
    const bDir = project({});
    const b = joined(connect, bDir);
    await until(() => !!b.status().fetching?.[X], 'x waits for the key at b');
    await turn(a, connect, plain, 'plain');
    await until(() => heard(bDir, 'plain'), 'b hears x plain');
    // before, b kept the sealed pointer and tried it again every 10 s, never opening it
    await until(() => has(bDir, X, bytes) && !b.status().fetching, 'x is in place at b, without the key');
  } finally {
    fs.renameSync(keyFile + '.aside', keyFile);
  }
});

test('turned on while a lazy copy left a file in the cloud, the file is brought by its sealed chunks', async () => {
  const connect = memoryRoom();
  const bytes = crypto.randomBytes(80_000);
  const a = joined(connect, project({ 'moga.json': plain, [X]: bytes }));
  await until(() => !!chunks(connect), 'x is in the room');
  const bDir = project({});
  const b = joined(connect, bDir, { lazy: true });
  await until(() => !!b.status().away?.[X], 'x is left in the cloud at b');
  await turn(a, connect, config, 'sealed');
  await until(() => heard(bDir, 'sealed'), 'b hears x sealed');
  // before, b kept the plain pointer: bringing it fetched bytes the room no longer named, and wrote nothing
  assert.equal(await b.bring(X), true);
  assert.ok(has(bDir, X, bytes));
});
