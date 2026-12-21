// A copy that joins a room it has agreed on no project with yet (just saved to the cloud, or opened from it) keeps what
// changed here since it started, on top of the room's project (docs/decisions/sync.md#layers, formal/system KeepBase).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Agreed, type Socket } from '../ops/live-sync.ts';
import { RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { memoryRoom, project, settle, write } from './live-room.ts';

const read = (dir: string, f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const comp = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: 1 } }] }] };
const files = { 'moga.json': { name: 'P' }, 'compositions/main.json': comp };

test('an edit made before the room answers is kept on top of the project the room has', async () => {
  const room = memoryRoom();
  // another device opened the same cloud save first and started the room, then changed the title
  const other = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  other.start();
  await settle();
  write(other, 'moga.json', { name: 'P', note: 'from the other device' });
  await settle();
  // this device starts from the same save; an edit lands before its hello is answered
  const here = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  write(here, 'compositions/main.json', { ...comp, meta: { title: 'edited while joining' } });
  here.start();
  await settle();
  await settle();
  assert.equal(read(here.dir, 'compositions/main.json').meta.title, 'edited while joining');
  assert.equal(read(other.dir, 'compositions/main.json').meta.title, 'edited while joining');
  assert.equal(read(here.dir, 'moga.json').note, 'from the other device');
  here.stop();
  other.stop();
});

test('restarted before its first upload reached the room, a copy keeps what changed since its save, not the whole save', async () => {
  const room = memoryRoom();
  const dir = project(files);
  // what it kept: no project agreed yet, and the save it started from
  const kept: Agreed = { rev: 0, files: {}, base: { 'moga.json': { name: 'P' }, 'compositions/main.json': comp } };
  // meanwhile another device started the room from the same save and changed the title
  const other = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  other.start();
  await settle();
  write(other, 'compositions/main.json', { ...comp, meta: { title: 'newer, from the other device' } });
  await settle();
  // this device edited something else while away
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'P', note: 'offline here' }));
  const back = new LiveSync(dir, 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0, agreed: kept });
  back.start();
  await settle();
  await settle();
  assert.equal(read(other.dir, 'compositions/main.json').meta.title, 'newer, from the other device');
  assert.equal(read(dir, 'compositions/main.json').meta.title, 'newer, from the other device');
  assert.equal(read(other.dir, 'moga.json').note, 'offline here');
  back.stop();
  other.stop();
});

test('a first upload that reaches a room filled meanwhile is refused, and never lands over that project', async () => {
  const core = new RoomCore({ load: async () => ({ rev: 0, owner: null, files: {} }), save: async () => {}, since: async () => null });
  const who = { id: 'u1', admin: false };
  const [X, Y] = ['0b1c2d3e-0000-4000-8000-000000000001', '0b1c2d3e-0000-4000-8000-000000000002'];
  // both copies found the room empty
  await core.receive(X, who, { t: 'hello', token: 'good', copy: X, seq: 0 });
  await core.receive(Y, who, { t: 'hello', token: 'good', copy: Y, seq: 0 });
  const first = await core.receive(X, who, {
    t: 'change',
    seq: 1,
    seed: true,
    changes: [{ file: 'moga.json', path: [], value: { name: 'P', note: 'from x' } }],
  });
  assert.equal(first[0].msg.t, 'applied');
  const late = await core.receive(Y, who, { t: 'change', seq: 1, seed: true, changes: [{ file: 'moga.json', path: [], value: { name: 'P' } }] });
  assert.equal(late.length, 1);
  const answer = late[0].msg;
  assert.equal(answer.t, 'state');
  assert.equal(answer.refused, true);
  // last says what the room applied from this copy (none of it); the seed's number is fenced all the same
  assert.equal(answer.last, 0);
  assert.deepEqual(answer.files['moga.json'], { name: 'P', note: 'from x' });
  // sent again on a socket it gave up: fenced
  assert.deepEqual(await core.receive(Y, who, { t: 'change', seq: 1, changes: [{ file: 'moga.json', path: [], value: { name: 'P' } }] }), [
    { to: Y, msg: { t: 'ignored', seq: 1, fence: 1 } },
  ]);
  const [after] = await core.receive(Y, who, { t: 'resync' });
  assert.equal(after.msg.t, 'state');
  assert.equal(after.msg.rev, answer.rev);
  assert.equal(after.msg.last, 0);
  assert.deepEqual(after.msg.files['moga.json'], { name: 'P', note: 'from x' });
});

test('a copy whose first upload is refused takes the room project with its own edits on top, and sends only those', async () => {
  const sent: ToRoom[] = [];
  const room = { name: 'P', note: 'from x' };
  const socket: Socket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    close: () => {},
    send: (text) => {
      const m = JSON.parse(text) as ToRoom;
      sent.push(m);
      const say = (msg: FromRoom) => setTimeout(() => socket.onmessage?.({ data: JSON.stringify(msg) }), 0);
      if (m.t === 'hello') say({ t: 'state', you: 'y', rev: 0, files: {}, last: 0, keys: true });
      if (m.t === 'change' && m.seed)
        say({ t: 'state', you: 'y', rev: 1, files: { 'moga.json': room, 'compositions/main.json': comp }, last: m.seq, keys: true, refused: true });
    },
  };
  const y = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => socket, gather: 0 });
  write(y, 'compositions/main.json', { ...comp, meta: { title: 'from y' } });
  y.start();
  setTimeout(() => socket.onopen?.(), 0);
  await settle();
  await settle();
  assert.deepEqual(read(y.dir, 'moga.json'), room);
  assert.equal(read(y.dir, 'compositions/main.json').meta.title, 'from y');
  const changes = sent.filter((m) => m.t === 'change');
  assert.equal(changes[0].t === 'change' && changes[0].seed, true);
  const after = changes[1];
  assert.ok(after && after.t === 'change' && !after.seed);
  assert.deepEqual(
    after.changes.map((c) => [c.file, c.path]),
    [['compositions/main.json', ['meta', 'title']]],
  );
  y.stop();
});
