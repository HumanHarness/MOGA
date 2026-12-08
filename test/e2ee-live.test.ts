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
import type { Applied, Files } from '../core/sync-patch.ts';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { hubMedia } from '../ops/live-sync.ts';
import { setUpload } from '../ops/media-ids.ts';
import * as seal from '../ops/seal.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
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
