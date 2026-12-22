// Live sync when the room fails part way through a change (docs/decisions/sync.md#reconnect): the Hub's count of the
// change's media (D1 and the owner's space) or the room's own write throws. The room applies none of it, so what it
// holds in memory is what its storage holds, and tells the copy `retry`; a room that answers nothing at all is given up
// by the copy's watchdog. Either way the copy says hello again and sends what is still changed here, and every copy
// ends the same. formal/sync/Room.tla checks the same for every order (Fails.cfg, Ghost.cfg, NoWatchdog.cfg,
// TwoDrops.cfg, FencedLast.cfg).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveSync } from '../ops/live-sync.ts';
import { RoomCore, type RoomStore, type Seen } from '../hub/room.ts';
import type { Files, FromRoom } from '../core/sync-patch.ts';
import { F, memoryRoom, project, settle, snapshot, write } from './live-room.ts';

const who = { id: 'u', admin: false };
const bytes = {
  $bytes: { size: 3, sha256: 'sha256-aa', chunks: ['sha256-aa'] },
};

/** A room over a store in memory whose bytes() throws while `fail` says so; what it keeps is `kept`. */
function failingRoom() {
  const kept = {
    rev: 0,
    owner: null as string | null,
    files: { 'a.json': { x: 0 } } as Files,
    seen: {} as Record<string, Seen>,
  };
  const counted: [string[], string[]][] = [];
  const o = { fail: true };
  const store: RoomStore = {
    load: async () => structuredClone(kept),
    save: async (rev, owner, files, _applied, seen) => {
      kept.rev = rev;
      kept.owner = owner;
      for (const [f, v] of Object.entries(files)) {
        if (v === undefined) delete kept.files[f];
        else kept.files[f] = structuredClone(v);
      }
      if (seen) kept.seen[seen[0]] = seen[1];
    },
    since: async () => [],
    bytes: async (added, gone) => {
      if (o.fail) throw new Error('D1 is not answering');
      counted.push([added, gone]);
    },
  };
  return { core: new RoomCore(store), kept, counted, o };
}

test('a change whose media the Hub could not count is not applied: the room keeps nothing of it and says retry', async () => {
  const { core, kept, o } = failingRoom();
  await core.receive('s1', who, {
    t: 'hello',
    copy: 'copy-0001',
    seq: 0,
    keys: true,
  });
  const out = await core.receive('copy-0001', who, {
    t: 'change',
    seq: 1,
    changes: [
      { file: 'media/clip.mp4', path: [], value: bytes },
      { file: 'a.json', path: ['x'], value: 1 },
    ],
  });
  assert.deepEqual(
    out.map((x) => [x.to, x.msg.t, (x.msg as { code?: string }).code]),
    [['copy-0001', 'error', 'retry']],
  );
  // memory and storage agree: neither has the change, and the revision did not move
  const view = await core.view();
  assert.equal(view.rev, 0);
  assert.deepEqual(view.files, kept.files);
  assert.deepEqual(view.files, { 'a.json': { x: 0 } });
  // a copy that joins now sees the room's project as every other copy has it
  const fresh = (await core.receive('s2', who, { t: 'hello' }))[0]!.msg as Extract<FromRoom, { t: 'state' }>;
  assert.deepEqual(fresh.files, { 'a.json': { x: 0 } });
  // back: the hello's answer says change 1 was never applied, and the copy sends it again as change 2
  const back = (
    await core.receive('s3', who, {
      t: 'hello',
      rev: 0,
      copy: 'copy-0001',
      seq: 1,
      keys: true,
    })
  )[0]!.msg as { last?: number };
  assert.equal(back.last, 0);
  o.fail = false;
  const again = await core.receive('copy-0001', who, {
    t: 'change',
    seq: 2,
    changes: [
      { file: 'media/clip.mp4', path: [], value: bytes },
      { file: 'a.json', path: ['x'], value: 1 },
    ],
  });
  assert.equal(again[0]!.msg.t, 'applied');
  assert.deepEqual(kept.files, { 'a.json': { x: 1 }, 'media/clip.mp4': bytes });
  assert.equal(kept.rev, 1);
});

test("a hello whose answer was lost, said again: the answer still says the room never applied the copy's change", async () => {
  const { core } = failingRoom();
  await core.receive('s1', who, {
    t: 'hello',
    copy: 'copy-0002',
    seq: 0,
    keys: true,
  });
  // change 1 is lost with the socket; the next hello fences it, and its answer is lost too
  const first = (
    await core.receive('s2', who, {
      t: 'hello',
      rev: 0,
      copy: 'copy-0002',
      seq: 1,
      keys: true,
    })
  )[0]!.msg as { last?: number };
  assert.equal(first.last, 0);
  // before, this answer said the fence (1), and the copy took change 1 as applied and never sent it
  const second = (
    await core.receive('s3', who, {
      t: 'hello',
      rev: 0,
      copy: 'copy-0002',
      seq: 1,
      keys: true,
    })
  )[0]!.msg as { last?: number };
  assert.equal(second.last, 0);
  // and a late change 1 on the socket given up is still ignored, and said so (a copy waiting on it numbers past it)
  assert.deepEqual(
    await core.receive('copy-0002', who, {
      t: 'change',
      seq: 1,
      changes: [{ file: 'a.json', path: ['x'], value: 9 }],
    }),
    [{ to: 'copy-0002', msg: { t: 'ignored', seq: 1, fence: 1 } }],
  );
});

/** Two copies of one project on a room in memory; the first starts it. */
async function twoCopies(answerMs?: number) {
  const room = memoryRoom();
  const copies = [{ 'moga.json': { name: 'P' }, [F]: { meta: { title: 'A' } } }, { 'moga.json': { name: 'empty' } }].map(
    (files) =>
      new LiveSync(project(files), 'room-0001', {
        token: () => 'good',
        connect: () => room.connect('good'),
        gather: 0,
        ...(answerMs ? { answerMs } : {}),
      }),
  );
  for (const c of copies) {
    c.start();
    await settle();
  }
  return { room, copies };
}

test("the room's write fails: the copy hears retry, says hello again and sends its change, and every copy ends the same", async () => {
  const { room, copies } = await twoCopies();
  const [a, b] = copies as [LiveSync, LiveSync];
  room.failNext();
  write(a, F, { meta: { title: 'B' } });
  await new Promise((r) => setTimeout(r, 2500));
  await settle();
  assert.equal(JSON.parse(snapshot(b.dir)[F] as string).meta.title, 'B');
  assert.deepEqual(snapshot(a.dir), snapshot(b.dir));
  assert.deepEqual((room.saved.files[F] as { meta: { title: string } }).meta.title, 'B');
  // what the room kept is what it held: a restart changes nothing
  room.restart();
  assert.deepEqual((await room.core.view()).files, room.saved.files);
  for (const c of copies) c.stop();
});

test('a room that never answers a change: the copy gives up waiting, says hello again, and its edits reach the others', async () => {
  const { room, copies } = await twoCopies(100);
  const [a, b] = copies as [LiveSync, LiveSync];
  room.muteNext();
  write(a, F, { meta: { title: 'C' } });
  await settle();
  // the room has not answered; without the watchdog the copy waited here for as long as the socket stayed open
  assert.equal(JSON.parse(snapshot(b.dir)[F] as string).meta.title, 'A');
  await new Promise((r) => setTimeout(r, 2500));
  await settle();
  assert.equal(JSON.parse(snapshot(b.dir)[F] as string).meta.title, 'C');
  // and the next edit goes out as before
  write(a, F, { meta: { title: 'D' } });
  await settle();
  assert.equal(JSON.parse(snapshot(b.dir)[F] as string).meta.title, 'D');
  assert.deepEqual(snapshot(a.dir), snapshot(b.dir));
  for (const c of copies) c.stop();
});
