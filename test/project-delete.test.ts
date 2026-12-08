// Deleting a cloud project while copies of it are open (hub/project-life.ts, docs/decisions/sync.md#delete): the row is
// marked first, the room is purged in its turn, the space lets go at once, a deleted project's room lets nobody in, a
// deletion that stopped half way is carried on, and a copy told "deleted" keeps its folder. formal/delete checks the design.
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { lifeOf, moveProject, DELETED } from '../hub/project-life.ts';
import { RoomCore } from '../hub/room.ts';
import { isProjectDeleted } from '../core/sync-patch.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const t = new Date().toISOString();
const token = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', token);
process.env.MOGA_HUB_TOKEN = token;
const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
/** The projects Ana's space lists (space-projects.ts), being deleted or not. */
const ids = async () => {
  const { listAsk } = await import('../hub/space.ts');
  return ((await listAsk(env, 'user_ana', { op: 'projects' })).projects ?? []).map((p) => p.id);
};

test('a project goes live, deleting, gone, and nowhere else', () => {
  assert.equal(lifeOf({ deleting_at: null }), 'live');
  assert.equal(lifeOf({ deleting_at: t }), 'deleting');
  assert.equal(lifeOf(null), 'gone');
  assert.equal(moveProject('live', 'deleting'), 'deleting');
  assert.equal(moveProject('deleting', 'deleting'), 'deleting', 'deleting again carries it on');
  assert.throws(() => moveProject('deleting', 'live'), /cannot go from deleting to live/);
  assert.throws(() => moveProject('live', 'gone'), /cannot go from live to gone/, 'never let go before it is marked');
});

test('a project half deleted is no one’s to read or save, and its room’s alarm finishes it and gives its space back', async () => {
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'a file only this project holds');
  const saved = await run(dir, 'cloud_save');
  assert.ok((await run(dir, 'cloud_projects')).used > 0);
  // the Worker was cut off after step 1: the room's record says deleting
  const { metaOf, setLife } = await import('../hub/room-meta.ts');
  await setLife(env, saved.project, 'deleting');
  await assert.rejects(run(dir, 'cloud_save'), /no such project/, 'nothing saved into it');
  // the room's alarm (Room.alarm) carries it on from its record alone
  const { resumeDeletion } = await import('../hub/project-delete.ts');
  await resumeDeletion(env, (await metaOf(env, saved.project))!);
  assert.ok(!(await ids()).includes(saved.project), 'its space no longer lists it');
  assert.equal((await run(dir, 'cloud_projects')).used, 0, 'its bytes left the quota');
  const m = await metaOf(env, saved.project);
  assert.equal(m?.life, 'gone', 'its room keeps its record, gone');
  const { setMeta } = await import('../hub/room-meta.ts');
  await assert.rejects(setMeta(env, saved.project, { name: 'back' }, 'user_mallory'), /being deleted/, 'and nobody starts it again');
});

test('deleting again carries on a deletion that stopped half way', async () => {
  const dir = tmpProject();
  const saved = await run(dir, 'cloud_save');
  const { setLife } = await import('../hub/room-meta.ts');
  await setLife(env, saved.project, 'deleting');
  assert.equal((await run(dir, 'cloud_delete', { id: saved.project })).deleted, true);
  assert.ok(!(await ids()).includes(saved.project));
});

test('a deleted project’s room lets nobody in, so no one takes over what is left of it', async () => {
  const core = new RoomCore({
    load: async () => ({ rev: 3, owner: 'user_ana', files: { 'moga.json': '{}' } }),
    save: async () => {},
    since: async () => null,
    ownerOf: async () => false,
  });
  const out = await core.receive('c1', { id: 'user_mallory', admin: false }, { t: 'hello', rev: 0 } as never);
  assert.deepEqual(
    out.map((o) => o.msg),
    [{ t: 'error', error: DELETED.error, code: 'deleted' }],
  );
});

type Sock = {
  sent: string[];
  closed?: number;
  att: unknown;
  send(t: string): void;
  close(c?: number): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
};
const sock = (): Sock => ({
  sent: [],
  att: { who: { id: 'user_ana' } },
  send(x) {
    this.sent.push(x);
  },
  close(c) {
    this.closed = c;
  },
  serializeAttachment(v) {
    this.att = v;
  },
  deserializeAttachment() {
    return this.att;
  },
});
const ROOM_META = { id: 'pjroom0000000000000000', owner: 'user_ana', name: 'Room', latest: null, updated: t };
function fakeRoom(life: 'live' | 'deleting' | 'gone' = 'live') {
  const data = new Map<string, unknown>([
    ['name', 'pjroom0000000000000000'],
    ['meta', { ...ROOM_META, life }],
    ['rev', 4],
    ['f:moga.json', '{}'],
  ]);
  const sockets: Sock[] = [sock(), sock()];
  const storage = {
    get: async (k: string) => data.get(k),
    list: async (o: { prefix: string }) => new Map([...data].filter(([k]) => k.startsWith(o.prefix))),
    put: async (e: Record<string, unknown>) => Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
    deleteAll: async () => data.clear(),
  };
  // a room with no record asks D1 once whether it kept that project before rooms did (legacy.ts); nothing else
  const DB = {
    prepare: (q: string) => {
      if (!q.includes('FROM legacy_projects WHERE id')) throw new Error('the room reads no table to know its project');
      return { bind: () => ({ first: async () => null }) };
    },
  };
  return { data, sockets, storage, DB };
}

test('the room is purged in its turn: a message under way ends first, then every copy hears "deleted" and the storage goes', async () => {
  const { Room } = await import('../hub/room.ts');
  const f = fakeRoom('deleting');
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => f.sockets, storage: f.storage } as never, { DB: f.DB } as never) as unknown as {
    turn: Promise<unknown>;
    purge(): Promise<{ closed: number }>;
  };
  let finish!: () => void;
  const underWay = new Promise<void>((r) => (finish = r));
  const order: string[] = [];
  room.turn = underWay.then(() => order.push('message'));
  const purged = room.purge().then((r) => (order.push('purge'), r));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(f.data.size, 4, 'nothing goes while a message that read the project is under way');
  finish();
  assert.deepEqual(await purged, { closed: 2 });
  assert.deepEqual(order, ['message', 'purge']);
  assert.deepEqual([...f.data.keys()].sort(), ['meta', 'name', 'snaps'], 'the Durable Object keeps nothing but the project’s record and saves');
  assert.equal((f.data.get('meta') as { life: string }).life, 'deleting');
  for (const s of f.sockets) {
    assert.equal(s.closed, DELETED.code);
    assert.deepEqual(JSON.parse(s.sent[0]!), { t: 'error', error: DELETED.error, code: 'deleted' });
  }
  assert.deepEqual(await room.purge(), { closed: 2 }, 'safe to run again');
});

test('a socket to a deleted project’s room hears "deleted" and leaves nothing behind', async () => {
  const { Room } = await import('../hub/room.ts');
  const f = fakeRoom('deleting');
  const accepted: Sock[] = [];
  (globalThis as Record<string, unknown>).WebSocketPair = class {
    constructor() {
      const s = sock();
      return [sock(), s] as never;
    }
  };
  const room = new Room({ acceptWebSocket: (s: Sock) => accepted.push(s), getWebSockets: () => accepted, storage: f.storage } as never, { DB: f.DB } as never);
  await room.fetch(new Request('https://hub/v1/rooms/pjroom0000000000000000', { headers: { upgrade: 'websocket' } })).catch(() => {});
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0]!.closed, DELETED.code);
  assert.equal(JSON.parse(accepted[0]!.sent[0]!).code, 'deleted');
  assert.deepEqual([...f.data.keys()].sort(), ['meta', 'name', 'snaps'], 'what was left of the room is emptied, all but its record and saves');
});

test('a room with no project, or one being deleted, lets nobody in and links nothing under it', async () => {
  const { Room } = await import('../hub/room.ts');
  (globalThis as Record<string, unknown>).WebSocketPair = class {
    constructor() {
      return [sock(), sock()] as never;
    }
  };
  const linked: string[] = [];
  const SPACES = { idFromName: (n: string) => n, get: () => ({ fetch: async () => (linked.push('link'), Response.json({ ok: true })) }) };
  for (const life of ['live', 'deleting', 'gone', null] as const) {
    const f = fakeRoom(life ?? 'live');
    if (!life) f.data.delete('meta');
    const accepted: Sock[] = [];
    const room = new Room(
      { acceptWebSocket: (s: Sock) => accepted.push(s), getWebSockets: () => accepted, storage: f.storage } as never,
      {
        DB: f.DB,
        SPACES,
      } as never,
    ) as unknown as { store: { bytes(a: string[], g: string[]): Promise<void>; ownerOf(): Promise<string | false> } };
    linked.length = 0;
    await room.store.bytes([], ['sha256-' + '2'.repeat(64)]);
    assert.equal(linked.length, life === 'live' ? 1 : 0, `${life}: ${life === 'live' ? 'its owner’s space keeps its files' : 'nothing linked'}`);
    assert.equal(await room.store.ownerOf(), life === 'live' ? 'user_ana' : false);
    await (room as unknown as { fetch(r: Request): Promise<Response> })
      .fetch(new Request('https://hub/v1/rooms/pjroom0000000000000000', { headers: { upgrade: 'websocket' } }))
      .catch(() => {});
    assert.equal(accepted[0]!.closed, life === 'live' ? undefined : DELETED.code);
  }
});

test('a copy told "deleted" knows it was that, and stops: its folder stays', async () => {
  const { LiveSync } = await import('../ops/live-copy.ts');
  const { isProjectDeleted } = await import('../core/sync-patch.ts');
  const dir = tmpProject();
  type S = {
    onopen: (() => void) | null;
    onmessage: ((e: { data: string }) => void) | null;
    onclose: (() => void) | null;
    onerror: null;
    send(): void;
    close(): void;
  };
  const sockets: S[] = [];
  const sync = new LiveSync(dir, 'pjroom0000000000000000', {
    token: () => 'x',
    connect: () => {
      const s: S = { onopen: null, onmessage: null, onclose: null, onerror: null, send() {}, close() {} };
      sockets.push(s);
      return s as never;
    },
  } as never);
  sync.start();
  await new Promise((r) => setTimeout(r, 20));
  sockets[0]!.onopen?.();
  sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'error', error: DELETED.error, code: 'deleted' }) });
  await new Promise((r) => setTimeout(r, 50));
  const s = sync.status();
  assert.equal(s.state, 'error');
  assert.ok(isProjectDeleted(s.error), 'live-sync.ts leftCloud hears it: forgets the room and the binding');
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(sockets.length, 1, 'it does not join again');
  assert.ok(fs.existsSync(path.join(dir, 'moga.json')), 'the folder stays');
  sync.stop();
});

test('deleting gives back the quota its uploads reserved, and a project being deleted takes no more', async () => {
  const dir = tmpProject();
  const saved = await run(dir, 'cloud_save');
  const reserveIt = (b: object) =>
    fetch(`${url}/v1/projects/${saved.project}/reserve`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(b),
    });
  const chunk = 'sha256-' + '7'.repeat(64);
  const before = (await run(dir, 'cloud_projects')).used;
  assert.equal((await reserveIt({ sha256: 'sha256-' + '8'.repeat(64), size: 5_000_000, chunks: [chunk] })).status, 200);
  assert.equal((await run(dir, 'cloud_projects')).used, before + 5_000_000, 'an upload under way counts');
  // the mark is set; the reservation that raced it is refused
  const { setLife } = await import('../hub/room-meta.ts');
  await setLife(env, saved.project, 'deleting');
  const late = await reserveIt({ sha256: 'sha256-' + '9'.repeat(64), size: 10, chunks: ['sha256-' + '6'.repeat(64)] });
  assert.equal(late.status, 410);
  assert.ok(isProjectDeleted(((await late.json()) as { error: string }).error));
  await run(dir, 'cloud_delete', { id: saved.project });
  assert.equal((await run(dir, 'cloud_projects')).used, 0, 'the reservation went with it');
  const { holds } = await import('../hub/space.ts');
  assert.equal(await holds(env, 'user_ana', chunk), false, 'its chunk needs room of its own now');
});

test('a copy that turns local forgets why its files were not in that cloud', async () => {
  const { leftCloud } = await import('../ops/live-sync.ts');
  const { idOf, mediaTable, setUpload } = await import('../ops/media-ids.ts');
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'big.mp4'), 'bytes');
  fs.writeFileSync(path.join(dir, 'media', 'small.png'), 'png');
  idOf(dir, 'media/big.mp4');
  idOf(dir, 'media/small.png');
  setUpload(dir, 'media/big.mp4', { device: 'mac', state: 'over-quota', need: 10 });
  leftCloud(dir, 'pjroom0000000000000000');
  assert.deepEqual(
    Object.values(mediaTable(dir)).map((e) => [e.path, e.upload ?? null]),
    [
      ['media/big.mp4', null],
      ['media/small.png', null],
    ],
  );
});
