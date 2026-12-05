// Live sync end to end without Cloudflare (docs/decisions/sync.md): two copies of a project in two folders, each a
// LiveSync, joined to one RoomCore (hub/room.ts) over sockets in memory that deliver in order, as a WebSocket does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import type { Files } from '../core/sync-patch.ts';

const tick = () => new Promise((r) => setTimeout(r, 5));
async function settle() {
  for (let i = 0; i < 20; i++) await tick();
}

function memoryRoom(owner = 'u1') {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
    },
  });
  const sockets = new Map<string, { s: Socket; joined: boolean; up: boolean }>();
  let chain = Promise.resolve();
  let n = 0;
  return {
    core,
    /** Cuts every socket, as a network drop does. */
    drop() {
      for (const x of sockets.values()) {
        x.up = false;
        x.s.onclose?.();
      }
      sockets.clear();
    },
    connect(token: string | undefined): Socket {
      const id = `c${++n}`;
      const s: Socket = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        close: () => {
          if (!sockets.has(id)) return;
          sockets.delete(id);
          setTimeout(() => s.onclose?.(), 0);
        },
        send: (text) => {
          const m = JSON.parse(text) as ToRoom;
          chain = chain.then(async () => {
            if (!sockets.get(id)?.up) return;
            const who = m.t === 'hello' || sockets.get(id)!.joined ? (token === 'good' ? { id: owner, admin: false } : null) : null;
            const out = await core.receive(id, who, m);
            if (m.t === 'hello' && !out.some((o) => o.msg.t === 'error')) sockets.get(id)!.joined = true;
            for (const { to, msg } of out) {
              const targets = to === 'all' ? [...sockets.values()].filter((x) => x.joined) : [sockets.get(id)!];
              for (const t of targets) deliver(t.s, msg);
            }
          });
        },
      };
      sockets.set(id, { s, joined: false, up: true });
      setTimeout(() => s.onopen?.(), 0);
      return s;
    },
  };
}
const deliver = (s: Socket, msg: FromRoom) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(msg) }), 0);

function project(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sync-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
  }
  return dir;
}
const read = (dir: string, f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
/** Writes a file as an operation would, and tells the copy, as the web version's file system does. */
function write(sync: LiveSync, f: string, v: unknown) {
  const p = path.join(sync.dir, f);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  sync.noteWrite(p);
}

const comp = {
  meta: { title: 'Launch' },
  scenes: [
    {
      id: 's1',
      layers: [
        { id: 'a', props: { x: 1 } },
        { id: 'b', props: { x: 2 } },
      ],
    },
  ],
};

async function pair() {
  const room = memoryRoom();
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, 'compositions/main.json': comp }), 'room-0001', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  });
  one.start();
  await settle();
  // the second copy is an empty project that joins the room, as another browser opening the room's link
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await settle();
  return { room, one, two };
}

test('the first copy starts the room; a copy that joins becomes its project', async () => {
  const { one, two } = await pair();
  assert.equal(one.status().state, 'live');
  assert.equal(two.status().state, 'live');
  assert.deepEqual(read(two.dir, 'compositions/main.json'), comp);
  assert.deepEqual(read(two.dir, 'moga.json'), { name: 'P' });
  one.stop();
  two.stop();
});

test('a change in one copy shows in the other, and back', async () => {
  const { one, two } = await pair();
  const c = structuredClone(comp);
  c.scenes[0]!.layers[0]!.props.x = 50;
  write(one, 'compositions/main.json', c);
  await settle();
  assert.equal(read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x, 50);
  write(two, 'locales/en.json', { Launch: 'Launch' });
  await settle();
  assert.deepEqual(read(one.dir, 'locales/en.json'), { Launch: 'Launch' });
  assert.equal(one.status().rev, two.status().rev);
  one.stop();
  two.stop();
});

test('two copies editing different elements at once both keep their edit', async () => {
  const { one, two } = await pair();
  const a = structuredClone(comp);
  a.scenes[0]!.layers[0]!.props.x = 10;
  const b = structuredClone(comp);
  b.scenes[0]!.layers[1]!.props.x = 20;
  write(one, 'compositions/main.json', a);
  write(two, 'compositions/main.json', b);
  await settle();
  for (const s of [one, two])
    assert.deepEqual(
      read(s.dir, 'compositions/main.json').scenes[0].layers.map((l: { props: { x: number } }) => l.props.x),
      [10, 20],
    );
  one.stop();
  two.stop();
});

test('the same property set in both at once ends the same in both', async () => {
  const { one, two } = await pair();
  write(one, 'compositions/main.json', { ...comp, meta: { title: 'one' } });
  write(two, 'compositions/main.json', { ...comp, meta: { title: 'two' } });
  await settle();
  const t1 = read(one.dir, 'compositions/main.json').meta.title;
  assert.equal(read(two.dir, 'compositions/main.json').meta.title, t1);
  one.stop();
  two.stop();
});

test('a copy cut off keeps its edits and sends them once back', async () => {
  const { room, one, two } = await pair();
  room.drop();
  await settle();
  assert.equal(one.status().state, 'offline');
  write(one, 'compositions/main.json', { ...comp, meta: { title: 'offline edit' } });
  // back after the first retry (1 s)
  await new Promise((r) => setTimeout(r, 1300));
  await settle();
  assert.equal(one.status().state, 'live');
  assert.equal(read(two.dir, 'compositions/main.json').meta.title, 'offline edit');
  one.stop();
  two.stop();
});

test('someone else is turned away', async () => {
  const room = memoryRoom();
  const one = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0002', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  }).start();
  await settle();
  const other = new LiveSync(project({ 'moga.json': { name: 'X' } }), 'room-0002', {
    token: () => undefined,
    connect: () => room.connect(undefined),
    gather: 0,
  }).start();
  await settle();
  assert.equal(other.status().state, 'error');
  assert.deepEqual(read(other.dir, 'moga.json'), { name: 'X' });
  one.stop();
  other.stop();
});
