// Presence across devices (ops/presence-live.ts, docs/decisions/studio.md#presence): two copies of a live-synced project
// in two folders, each tying its presence to its LiveSync as ops/live-sync.ts does, joined to one RoomCore in memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveSync } from '../ops/live-sync.ts';
import { presenceLink, type PresenceLink } from '../ops/presence-live.ts';
import { heardRemote, participants, reportHere } from '../ops/presence.ts';
import { presenceList } from '../core/sync-patch.ts';
import { F, memoryRoom, project, settle, virtualClock, wait } from './live-room.ts';

virtualClock();

const start = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: 1 } }] }] };

function copy(room: ReturnType<typeof memoryRoom>, files: Record<string, unknown>, name: string, device: string) {
  let link: PresenceLink | undefined;
  const sync: LiveSync = new LiveSync(project(files), 'room-p001', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    device: { id: name, name: device },
    onState: (s) => link?.state(s.state),
    onPresence: (by, list, d, fresh) => link?.heard(by, list, d, fresh),
  });
  link = presenceLink(sync.dir, (list, fresh) => sync.sayPresence(list, fresh));
  return { sync, link, stop: () => (link!.stop(), sync.stop()) };
}

test("each device shows who is on the other, with the device's name; leaving live drops them", async () => {
  const room = memoryRoom();
  const mac = copy(room, { 'moga.json': { name: 'P' }, [F]: start }, 'd-mac', 'Mac');
  reportHere(mac.sync.dir, { id: 'window-m', kind: 'person', name: 'Ana', state: 'looking', where: { composition: 'main', elements: ['a'] } });
  mac.sync.start();
  await settle();
  // a copy that joins later hears the first one's list (its own, fresh, is answered)
  const pc = copy(room, { 'moga.json': { name: 'empty' } }, 'd-pc', 'PC');
  reportHere(pc.sync.dir, { id: 'agent-x', kind: 'agent', name: 'Claude Code', client: 'claude-code', state: 'editing' });
  pc.sync.start();
  await settle();
  const onPc = participants(pc.sync.dir).find((p) => p.device === 'Mac');
  assert.equal(onPc?.name, 'Ana');
  assert.equal(onPc?.state, 'looking');
  assert.deepEqual(onPc?.where, { composition: 'main', elements: ['a'] });
  assert.match(onPc!.id, /:window-m$/, "the other device's ids keep theirs after its copy's");
  const onMac = participants(mac.sync.dir).find((p) => p.device === 'PC');
  assert.equal(onMac?.state, 'editing');
  assert.equal(onMac?.client, 'claude-code');
  // a change here is told there, once a second at most
  reportHere(pc.sync.dir, { id: 'agent-x', kind: 'agent', name: 'Claude Code', client: 'claude-code', state: 'looking' });
  await wait(1200);
  await settle();
  assert.equal(participants(mac.sync.dir).find((p) => p.device === 'PC')?.state, 'looking');
  // the local list told is this computer's only: the Mac's window does not come back to it from the PC
  assert.equal(participants(mac.sync.dir).filter((p) => p.name === 'Ana').length, 1);
  // the PC leaves live: the Mac's participants are no longer shown there
  pc.stop();
  await settle();
  assert.equal(participants(pc.sync.dir).filter((p) => p.device).length, 0);
  mac.stop();
});

test("a device's empty list (its copy closed) takes its participants away; a list replaces the one before", () => {
  const dir = project({ 'moga.json': { name: 'P' } });
  assert.equal(heardRemote(dir, 'c9', [{ id: 'w', kind: 'person', name: 'Bo', state: 'here' }], 'iPad'), true);
  assert.equal(heardRemote(dir, 'c9', [{ id: 'w', kind: 'person', name: 'Bo', state: 'away' }], 'iPad'), false);
  assert.deepEqual(
    participants(dir).map((p) => [p.id, p.state, p.device]),
    [['c9:w', 'away', 'iPad']],
  );
  heardRemote(dir, 'c9', []);
  assert.deepEqual(participants(dir), []);
});

test('the room passes on only a well-formed list, cut to what it carries', () => {
  assert.equal(presenceList('x'), null);
  assert.equal(presenceList([{ id: 'w', kind: 'robot', name: 'Bo', state: 'here' }]), null);
  assert.equal(presenceList(Array.from({ length: 51 }, (_, i) => ({ id: `w${i}`, kind: 'person', name: 'Bo', state: 'here' }))), null);
  assert.deepEqual(
    presenceList([{ id: 'w', kind: 'person', name: 'Bo', state: 'editing', seen: 5, where: { composition: 'main', t: -1, elements: [1, 'a'] } }]),
    [{ id: 'w', kind: 'person', name: 'Bo', state: 'editing', where: { composition: 'main', elements: ['a'] } }],
  );
});

test("the room tells the others an empty list as a copy's socket closes, unless the copy is back on a new one", async () => {
  const { Room } = await import('../hub/room.ts');
  const socket = (a: object) => {
    let at = a;
    const got: string[] = [];
    return {
      got,
      close() {},
      send: (t: string) => got.push(t),
      deserializeAttachment: () => at,
      serializeAttachment: (x: object) => void (at = x),
    };
  };
  const who = { id: 'u1', admin: false };
  // read: a reader's socket, whose close hands no place on
  const mac = socket({ id: 's1', who, device: 'd-mac', copy: 'c-mac', read: 'x' });
  const pc = socket({ id: 's2', who, device: 'd-pc', copy: 'c-pc' });
  const sockets = [mac, pc];
  // an empty room's storage: a copy's last socket closing loads the room to tell its waiting asks the device is away
  const storage = { get: async () => undefined, list: async () => new Map(), put: async () => {}, delete: async () => 0 };
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => sockets, storage } as never, {} as never);
  await room.webSocketClose(mac as never);
  assert.deepEqual(
    pc.got.map((t) => JSON.parse(t)),
    [{ t: 'presence', by: 'c-mac', list: [] }],
  );
  // the Mac's copy back on a new socket before the old one closed
  pc.got.length = 0;
  const old = socket({ id: 's3', who, device: 'd-mac', copy: 'c-mac', read: 'x' });
  sockets.push(old, socket({ id: 's4', who, device: 'd-mac', copy: 'c-mac' }));
  await room.webSocketClose(old as never);
  assert.deepEqual(pc.got, []);
});
