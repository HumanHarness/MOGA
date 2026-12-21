// A member let go of an organization while their copy is open is turned away (sync/access_ended), and their edits stay
// on the device. Added back, the same open copy joins its room again: at once when the person reconnects
// (live_sync_reconnect, 重新连接), and by itself on a bounded backoff otherwise; what it changed while turned away lands
// exactly once, beside the other members' edits, and a change on its way when it was turned away is never sent again
// over a later one (formal/sync/Rejoin.tla). Found in a two-member UAT run (#2042): only a restart reconnected it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { Rejoin, rejoinWait } from '../ops/live-rejoin.ts';
import type { FromRoom } from '../core/sync-patch.ts';
import { F, memoryRoom, project, settle, write } from './live-room.ts';
import { LOG } from '../hub/room.ts';

const start = {
  meta: { title: 'Launch' },
  layers: [
    { id: 'a', props: { x: 1 } },
    { id: 'b', props: { x: 2 } },
  ],
};
type Comp = typeof start;
const read = (s: LiveSync): Comp => JSON.parse(fs.readFileSync(path.join(s.dir, F), 'utf8'));
const xOf = (c: Comp, id: string) => c.layers.find((l) => l.id === id)!.props.x;
const edit = (s: LiveSync, id: string, x: number) => {
  const c = read(s);
  c.layers.find((l) => l.id === id)!.props.x = x;
  write(s, F, c);
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function members(recheck?: number) {
  const room = memoryRoom('u1', LOG, 'org_team');
  const a = new LiveSync(project({ 'moga.json': { name: 'P' }, [F]: start }), 'room-rejoin', {
    token: () => 'person:ana',
    connect: () => room.connect('person:ana'),
    gather: 0,
  });
  const b = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-rejoin', {
    token: () => 'person:bo',
    connect: () => room.connect('person:bo'),
    gather: 0,
    ...(recheck ? { recheck } : {}),
  });
  return { room, a, b };
}

test('a member added back rejoins at once on reconnect; what they changed while away lands once beside the others', async (t) => {
  const { room, a, b } = members();
  t.after(() => (a.stop(), b.stop()));
  a.start();
  await settle();
  b.start();
  await settle();
  assert.equal(b.status().state, 'live');
  room.remove('bo');
  await settle();
  assert.equal(b.status().state, 'error');
  assert.equal(b.status().code, 'sync/access_ended');
  edit(b, 'a', 50); // kept here while turned away
  edit(a, 'b', 70); // another member edits meanwhile
  await settle();
  // only the person's edit waits: the join's own write of moga.json is not theirs
  assert.deepEqual(b.status().pending, [F]);
  b.rejoin();
  await settle();
  assert.equal(b.status().state, 'error', 'still not a member: turned away again, its edit still here');
  assert.deepEqual(b.status().pending, [F]);
  assert.equal(b.status().unconfirmed, undefined);
  const before = room.applied.length;
  room.admit('bo');
  b.rejoin();
  await settle();
  assert.equal(b.status().state, 'live');
  assert.equal(b.status().code, undefined);
  assert.equal(b.status().pending, undefined);
  for (const s of [a, b]) assert.deepEqual([xOf(read(s), 'a'), xOf(read(s), 'b')], [50, 70], s === a ? 'a' : 'b');
  assert.equal(room.applied.length - before, 1, "the edit made while away is applied once, and nobody's is sent again");
});

test('a copy turned away asks again by itself, less and less often, and rejoins once the person is a member again', async (t) => {
  const recheck = 40;
  const { room, a, b } = members(recheck);
  t.after(() => (a.stop(), b.stop()));
  a.start();
  await settle();
  b.start();
  await settle();
  const hellos = () => room.joins.length;
  room.remove('bo');
  await settle();
  edit(b, 'a', 51);
  const from = hellos();
  await wait(700);
  // 40, 80, 160, 320 ms: at most four more hellos in 0.7 s, never one every tick
  const asked = hellos() - from;
  assert.ok(asked >= 2 && asked <= 4, `asked again ${asked} times`);
  assert.equal(b.status().state, 'error');
  room.admit('bo');
  await wait(rejoinWait(asked, recheck) + 200);
  await settle();
  assert.equal(b.status().state, 'live', 'back by itself');
  assert.equal(xOf(read(a), 'a'), 51);
  // live again: the backoff starts over at the next refusal
  room.remove('bo');
  await settle();
  const again = hellos();
  room.admit('bo');
  await wait(recheck * 2 + 100);
  await settle();
  assert.equal(b.status().state, 'live');
  assert.equal(hellos() - again, 1);
});

test('the backoff is bounded: a copy turned away for good asks at most every ten minutes', () => {
  assert.equal(rejoinWait(0), 60_000);
  assert.equal(rejoinWait(1), 120_000);
  assert.equal(rejoinWait(10), 600_000);
  assert.equal(rejoinWait(1000), 600_000);
});

test('two refusals on one socket count once: the first wait is not doubled', async () => {
  let hellos = 0;
  const r = new Rejoin(() => hellos++, 40);
  const socket = {};
  r.refused(socket);
  r.refused(socket); // the room said ACCESS_ENDED twice before the socket closed
  await wait(60);
  assert.equal(hellos, 1, 'asked again after the first wait (40 ms), not the second (80 ms)');
  r.refused({}); // the next socket turned away: the second wait
  await wait(60);
  assert.equal(hellos, 1);
  await wait(40);
  assert.equal(hellos, 2);
  r.clear();
});

test('a change on its way when the copy was turned away is never sent again over a later edit once it rejoins', async (t) => {
  // the room keeps one change in its log: the copy back gets the whole project (state), not what it missed
  const room = memoryRoom('u1', 1, 'org_team');
  const a = new LiveSync(project({ 'moga.json': { name: 'P' }, [F]: start }), 'room-rejoin-unsure', {
    token: () => 'person:ana',
    connect: () => room.connect('person:ana'),
    gather: 0,
  });
  let cut = false;
  const b = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-rejoin-unsure', {
    token: () => 'person:bo',
    connect: () => {
      const inner = room.connect('person:bo');
      const outer: Socket = {
        send: (text) => inner.send(text),
        close: () => inner.close(),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      inner.onopen = () => outer.onopen?.();
      inner.onclose = () => outer.onclose?.();
      inner.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as FromRoom;
        // the room applied B's change; its answer is lost with the socket, so B does not know it landed
        if (cut && m.t === 'applied') {
          cut = false;
          inner.close();
          return;
        }
        outer.onmessage?.(e);
      };
      return outer;
    },
    gather: 0,
  });
  t.after(() => (a.stop(), b.stop()));
  a.start();
  await settle();
  b.start();
  await settle();
  cut = true;
  edit(b, 'a', 60);
  await settle();
  assert.equal(b.status().state, 'offline');
  assert.deepEqual(b.status().unconfirmed, [F], 'unsure whether the room applied it');
  assert.equal(xOf(read(a), 'a'), 60, 'it did');
  room.remove('bo');
  await wait(1200); // the next hello (live-answer.ts helloWait) is turned away
  await settle();
  assert.equal(b.status().state, 'error');
  // kept unsure, not written here again: it may have landed (it did), so it is unconfirmed, never pending
  assert.deepEqual(b.status().unconfirmed, [F]);
  assert.equal(b.status().pending, undefined);
  edit(a, 'a', 99); // a later edit of the same value by another member
  await settle();
  const before = room.applied.length;
  room.admit('bo');
  b.rejoin();
  await settle();
  assert.equal(b.status().state, 'live');
  assert.equal(room.applied.length, before, 'nothing of B is applied again');
  assert.equal(xOf(read(a), 'a'), 99, "the other member's later edit stands");
  assert.equal(xOf(read(b), 'a'), 99);
  assert.equal(b.status().pending, undefined);
  assert.equal(b.status().unconfirmed, undefined);
});
