// A copy past its plan's device limit (hub/room.ts lets it join as a reader): it sends nothing, notes included, keeps
// what changed here until the room lets it edit again, and says why (status read). Against a socket in memory.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adopt, LiveSync, readOnlyWhy, type Socket } from '../ops/live-sync.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, project, snapshot, tick, write, virtualClock, wait } from './live-room.ts';
import { READ_ONLY_MOVED, type FromRoom, type ToRoom } from '../core/sync-patch.ts';

virtualClock();

const settle = async () => {
  for (let i = 0; i < 20; i++) await wait(5);
};

test('a reader sends nothing, notes included, and all of it once it edits again', async () => {
  const comp = { meta: { title: 'Launch' }, scenes: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-read-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'P' }));
  fs.writeFileSync(path.join(dir, 'compositions/main.json'), JSON.stringify(comp));
  const files = { 'moga.json': { name: 'P' }, 'compositions/main.json': comp };
  const sent: ToRoom[] = [];
  let sock!: Socket;
  const say = (m: FromRoom) => setTimeout(() => sock.onmessage?.({ data: JSON.stringify(m) }), 0);
  let rev = 1;
  const sync = new LiveSync(dir, 'room-read', {
    token: () => 'good',
    gather: 0,
    connect: () => {
      sock = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        close: () => {},
        send: (text) => {
          const m = JSON.parse(text) as ToRoom;
          sent.push(m);
          if (m.t === 'hello') {
            say({ t: 'read', limit: 1 });
            say({ t: 'state', you: 'c1', rev, files, last: 0, keys: true });
          }
          if (m.t === 'change') say({ t: 'applied', rev: ++rev, by: 'c1', seq: m.seq, changes: m.changes });
        },
      };
      setTimeout(() => sock.onopen?.(), 0);
      return sock;
    },
  });
  sync.start();
  await settle();
  assert.match(sync.status().read ?? '', /only views it and changes nothing, notes included/);

  const put = (f: string, v: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
    sync.noteWrite(path.join(dir, f));
  };
  put('compositions/main.json', { ...comp, meta: { title: 'Changed' } });
  put('library/examples/n1.json', { id: 'n1', note: 'bigger title' });
  await settle();
  const changed = () => sent.flatMap((m) => (m.t === 'change' ? m.changes.map((c) => c.file) : []));
  assert.deepEqual(changed(), [], 'nothing, the note neither');

  // its own sign-in edits from another network now: it says that, never a plan full of devices
  say({ t: 'read', limit: 5, moved: true });
  await settle();
  assert.equal(sync.status().read, READ_ONLY_MOVED);
  assert.doesNotMatch(sync.status().read ?? '', /open on \d+ device/);

  // a device closed the project: this one edits again, and what waited goes
  say({ t: 'read', limit: null });
  await settle();
  assert.equal(sync.status().read, undefined);
  assert.ok(changed().includes('compositions/main.json'));
  assert.ok(changed().includes('library/examples/n1.json'), 'the note goes too');
  sync.stop();
});

schedules('the organization or device can make one copy read-only while an edit waits', async (seed, random, t) => {
  const room = memoryRoom('owner', undefined, 'org_team');
  const dir = project({ 'moga.json': { name: 'Test', lang: 'zh' } });
  const ctx = createContext(dir);
  let socket!: Socket;
  const sync = new LiveSync(dir, 'room-role', {
    token: () => 'person:editor',
    connect: () => (socket = room.connect('person:editor')),
    gather: 0,
  }).start();
  const forget = adopt(dir, sync);
  t.after(async () => {
    forget();
    sync.stop();
    await ctx.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const wait = async (f: () => boolean) => {
    for (let until = Date.now() + 5000; !f();) {
      assert.ok(!sync.status().error && Date.now() < until, JSON.stringify(sync.status()));
      await tick();
    }
    await sync.idle();
  };
  await wait(() => sync.status().rev === 1);
  const notify = async (m: FromRoom) => {
    socket.onmessage?.({ data: JSON.stringify(m) });
    await sync.idle();
  };
  const file = 'locales/en.json';
  for (let step = 0; step < 4; step++) {
    const change = { word: 'local-' + seed + '-' + step };
    const initial = room.saved.rev;
    // The file was written locally. The room changes this copy to reader before the gather timer runs.
    write(sync, file, change);
    await notify({ t: 'read', limit: 0 });
    for (let n = 1 + Math.floor(random() * 4); n > 0; n--) {
      const reason = random();
      await notify(reason < 0.33 ? { t: 'read', limit: 0 } : reason < 0.66 ? { t: 'read', limit: 1 } : { t: 'read', limit: 5, moved: true });
      assert.equal(readOnlyWhy(dir)?.why, sync.status().read);
      await assert.rejects(registry.run('put_strings', { lang: 'en', strings: { word: 'blocked' } }, ctx));
      await tick();
      await sync.idle();
      assert.equal(room.saved.rev, initial);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')), change);
    }
    await notify({ t: 'read', limit: null });
    await wait(() => sync.status().rev > initial);
    assert.equal(readOnlyWhy(dir), null);
    assert.equal(room.saved.rev, initial + 1);
    assert.deepEqual(room.saved.files[file], change);
  }
});

/** A copy of a project in a room; viewAt: the room makes it a reader just before it takes this copy's message of that
 * kind, already on its way (a plan gone down, or its sign-in taken over from another network). */
function copyIn(t: TestContext, room: ReturnType<typeof memoryRoom>, files: Record<string, unknown>, viewAt?: 'change' | 'hello') {
  let socket!: Socket;
  let armed = viewAt;
  const sync = new LiveSync(project(files), 'room-0001', {
    token: () => 'good',
    gather: 0,
    connect: () => {
      socket = room.connect('good');
      const send = socket.send.bind(socket);
      socket.send = (text) => {
        if ((JSON.parse(text) as ToRoom).t === armed) {
          armed = undefined;
          room.read(socket, 1);
        }
        send(text);
      };
      return socket;
    },
  });
  t.after(() => (sync.stop(), fs.rmSync(sync.dir, { recursive: true, force: true })));
  return {
    sync,
    read: (f: string) => JSON.parse(fs.readFileSync(path.join(sync.dir, f), 'utf8')),
    arm: () => (armed = 'change'),
    edits: () => room.read(socket, null),
  };
}
const saved = (title: string) => ({ 'moga.json': { name: 'P' }, 'compositions/main.json': { meta: { title }, scenes: [] } });
const titleIn = (c: { read(f: string): { meta?: { title: string } } }) => c.read('compositions/main.json').meta?.title;

test('a copy made a reader with its first upload on the way keeps the project, and so does the copy that joins next', async (t) => {
  const room = memoryRoom();
  const a = copyIn(t, room, saved('Same'), 'change');
  const b = copyIn(t, room, saved('Same'));
  a.sync.start();
  b.sync.start();
  await settle();
  assert.deepEqual(Object.keys(room.saved.files).sort(), ['compositions/main.json', 'moga.json']);
  for (const c of [a, b]) assert.equal(titleIn(c), 'Same');
  a.edits();
  write(a.sync, 'compositions/main.json', { meta: { title: 'Edited again' }, scenes: [] });
  await settle();
  assert.equal(titleIn(b), 'Edited again');
  assert.deepEqual(snapshot(a.sync.dir), snapshot(b.sync.dir));
});

test('a copy made a reader with an edit on the way keeps it, and sends it once it edits again', async (t) => {
  const room = memoryRoom();
  const [a, b] = [copyIn(t, room, saved('Before')), copyIn(t, room, saved('Before'))];
  a.sync.start();
  b.sync.start();
  await settle();
  a.arm();
  write(a.sync, 'compositions/main.json', { meta: { title: 'On its way' }, scenes: [] });
  await settle();
  assert.equal(titleIn(b), 'Before', "nothing of a reader's lands");
  assert.equal(titleIn(a), 'On its way');
  a.edits();
  await settle();
  assert.equal(titleIn(b), 'On its way');
});

test('a reader that found the room empty takes the newer project another copy fills it with, and does not undo it later', async (t) => {
  const room = memoryRoom();
  const a = copyIn(t, room, saved('Older save'), 'hello');
  a.sync.start();
  await settle();
  assert.equal(room.saved.rev, 0);
  const b = copyIn(t, room, saved('Newer save'));
  b.sync.start();
  await settle();
  assert.equal(titleIn(a), 'Newer save');
  a.edits();
  await settle();
  assert.equal(titleIn(b), 'Newer save');
});

test('a room left with no files takes the project of the next copy that has it', async (t) => {
  const room = memoryRoom();
  const who = { id: 'u1', admin: false };
  await room.core.receive('gone', who, { t: 'hello', copy: 'gone' });
  await room.core.receive('gone', who, { t: 'change', seq: 1, changes: [] });
  assert.equal(room.saved.rev, 1);
  const a = copyIn(t, room, saved('Kept'));
  a.sync.start();
  await settle();
  assert.equal(titleIn(a), 'Kept');
  assert.ok(room.saved.files['moga.json']);
});
