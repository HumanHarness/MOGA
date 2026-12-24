// A copy whose process ends with its change on its way (the phone's system ends the app in the background, the app
// quits) and starts again from what it kept (docs/decisions/sync.md#reconnect): with its id, last number and that
// change kept (LiveSyncOptions.keep), it says hello as the same copy, so the room's answer says whether the change
// landed and a message still on its way under that id is never applied. formal/sync/Room.tla Quit.cfg; Forget.cfg is
// the code before, a new id each start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Agreed, type CopyRecord, type Socket, type SyncStatus } from '../ops/live-sync.ts';
import { F, memoryRoom, project, settle, write, virtualClock } from './live-room.ts';
import { addSink, type Entry } from '../core/log.ts';

virtualClock();

const start = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [] as unknown[] }] };
type Comp = typeof start;
type Room = ReturnType<typeof memoryRoom>;

const read = (c: LiveSync) => JSON.parse(fs.readFileSync(path.join(c.dir, F), 'utf8')) as Comp;
const title = (c: LiveSync, t: string) => write(c, F, { ...read(c), meta: { title: t } });
/** How many changes the room applied that set the title to t. */
const applications = (room: Room, t: string) =>
  room.applied.filter((a) => a.changes.some((c) => 'value' in c && JSON.stringify(c.value ?? null).includes(`"${t}"`))).length;
async function idle(...cs: LiveSync[]) {
  for (let i = 0; i < 3; i++) {
    await settle();
    for (const c of cs) await c.idle();
  }
}

/** One device's copy of the project in `dir`, and what it keeps across its process ending (its MOGA home): what it
 * agreed with the room and, when `keeps`, who it is. Each `run` is the process starting again. What it sends can be
 * held (`hold`): held messages never reach the room until `release` sends them on the socket they were said on, which
 * stays open after the process ends, as a message already on the wire does. */
function device(room: Room, dir: string, name: string, keeps: boolean) {
  const kept: { agreed: Agreed | null; copy: CopyRecord | null } = { agreed: null, copy: null };
  const held: { socket: Socket; text: string }[] = [];
  let holding = false;
  const run = () => {
    const sync = new LiveSync(dir, name, {
      token: () => 'good',
      connect: () => {
        const inner = room.connect('good');
        const outer: Socket = {
          send: (t) => (holding && JSON.parse(t).t === 'change' ? held.push({ socket: inner, text: t }) : inner.send(t)),
          // the process ending leaves what it sent on the wire: the room may still get it
          close: () => {},
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
        };
        inner.onopen = () => outer.onopen?.();
        inner.onclose = () => outer.onclose?.();
        inner.onmessage = (e) => outer.onmessage?.(e);
        return outer;
      },
      gather: 0,
      agreed: structuredClone(kept.agreed),
      onAgreed: (a) => (kept.agreed = structuredClone(a)),
      ...(keeps ? { copy: structuredClone(kept.copy), keep: async (c: CopyRecord) => void (kept.copy = structuredClone(c)) } : {}),
    });
    return sync.start();
  };
  return {
    run,
    hold: (on: boolean) => (holding = on),
    kept,
    release: () => {
      for (const h of held.splice(0)) h.socket.send(h.text);
    },
  };
}

async function setup(room: Room, name: string, keeps: boolean) {
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [F]: start }), name, { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  one.start();
  await settle();
  const b = device(room, project({ 'moga.json': { name: 'empty' } }), name, keeps);
  const two = b.run();
  await idle(one, two);
  assert.equal(read(two).meta.title, 'Launch');
  return { one, b, two };
}

for (const keeps of [true, false])
  test(`killed after the room applied its change but before the answer came, then another copy changed it: ${keeps ? 'the change is not sent again' : 'before: sent again, over the later one'}`, async () => {
    // the room keeps too few changes to catch B up, so it sends the whole project (state), whose answer alone says
    // whether B's change landed
    const room = memoryRoom('u1', 1);
    const { one, b, two } = await setup(room, `restart-a-${keeps}`, keeps);
    // B's change reaches the room only as B's process ends, so B never hears it was applied
    b.hold(true);
    title(two, 'Mine');
    await idle(two);
    const dirB = two.dir;
    two.stop();
    b.release();
    await idle(one);
    assert.equal(read(one).meta.title, 'Mine', 'the room applied it');
    title(one, 'Theirs'); // later, in the room's order
    await idle(one);
    b.hold(false);
    const again = b.run();
    await idle(one, again);
    assert.equal(again.dir, dirB);
    if (keeps) {
      assert.equal(read(again).meta.title, 'Theirs', 'B takes the later change');
      assert.equal(read(one).meta.title, 'Theirs', 'A keeps its later change');
      assert.equal(applications(room, 'Mine'), 1, 'applied once, never again over the later one');
    } else assert.equal(applications(room, 'Mine'), 2, 'the code before sends it again under its new id');
    one.stop();
    again.stop();
  });

for (const keeps of [true, false])
  test(`killed with its change still on the wire, and undone before it starts again: ${keeps ? 'the late change is never applied' : 'before: it lands after the undo'}`, async () => {
    const room = memoryRoom();
    const { one, b, two } = await setup(room, `restart-b-${keeps}`, keeps);
    b.hold(true);
    title(two, 'Lost');
    await idle(two);
    assert.equal(read(one).meta.title, 'Launch', 'the room has not had it yet');
    two.stop();
    // while the app is not running, the person (or an agent) takes it back on this device
    fs.writeFileSync(path.join(two.dir, F), JSON.stringify(start, null, 2) + '\n');
    b.hold(false);
    const again = b.run();
    await idle(one, again);
    // ...and only now does the change said before the process ended reach the room
    b.release();
    await idle(one, again);
    if (keeps) {
      assert.equal(applications(room, 'Lost'), 0, 'fenced by the hello of the same copy');
      assert.equal(read(one).meta.title, 'Launch');
      assert.equal(read(again).meta.title, 'Launch');
    } else assert.equal(applications(room, 'Lost'), 1, 'the code before: its old id was never fenced');
    one.stop();
    again.stop();
  });

test('a kept record older than what the room applied from that id: the copy numbers on from the room’s', async () => {
  const room = memoryRoom();
  const { one, b, two } = await setup(room, 'restart-c', true);
  title(two, 'One');
  await idle(one, two);
  const old = structuredClone(b.kept.copy!);
  title(two, 'Two');
  await idle(one, two);
  two.stop();
  // the next start reads a record written before its last change (the writes after it were lost)
  b.kept.copy = old;
  const again = b.run();
  await idle(one, again);
  title(again, 'Three');
  await idle(one, again);
  assert.equal(read(one).meta.title, 'Three', 'its next change lands, not fenced as an old number');
  one.stop();
  again.stop();
});

// What the status says of edits made while the copy was not running (#2051): which files changed is kept only in
// memory, so a copy that starts again measures its files against what it agreed with the room. The edited file waits
// (pending), the others do not, offline too; and online it never says synced before the room has the edit
// (formal/sync/Status.tla Restart; StatusRestartBefore.cfg is the copy before, which took nothing measured as written).
test('edited while it was not running and started again offline: the edit is pending, the rest not; online it is never synced before the room has it', async (t) => {
  const room = memoryRoom();
  const dir = project({ 'moga.json': { name: 'P' }, [F]: start });
  let agreed: Agreed | null = null;
  let online = true;
  /** every status the copy said, and whether the room had the edit then */
  const seen: { s: SyncStatus; has: boolean }[] = [];
  const offline = (): Socket => {
    const s: Socket = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null };
    setTimeout(() => s.onclose?.(), 0);
    return s;
  };
  const runs: LiveSync[] = [];
  t.after(() => runs.forEach((r) => r.stop()));
  const run = () => {
    const sync = new LiveSync(dir, 'restart-offline', {
      token: () => 'good',
      connect: () => (online ? room.connect('good') : offline()),
      gather: 0,
      agreed: structuredClone(agreed),
      onAgreed: (a) => (agreed = structuredClone(a)),
      onState: (s) => seen.push({ s: structuredClone(s), has: applications(room, 'Away') > 0 }),
    });
    runs.push(sync);
    return sync.start();
  };
  const first = run();
  await idle(first);
  assert.equal(first.status().state, 'live');
  first.stop();
  // edited while MOGA was closed, then started again with no network
  fs.writeFileSync(path.join(dir, F), JSON.stringify({ ...start, meta: { title: 'Away' } }, null, 2) + '\n');
  online = false;
  const away = run();
  await idle(away);
  assert.equal(away.status().state, 'offline');
  assert.deepEqual(away.status().pending, [F], 'the file edited while closed waits; moga.json, unchanged, does not');
  away.stop();
  // and again, online: every status it says before the room has the edit names it as waiting
  online = true;
  seen.length = 0;
  const back = run();
  await idle(back);
  assert.equal(applications(room, 'Away'), 1);
  assert.equal(back.status().pending, undefined);
  assert.equal(back.status().unconfirmed, undefined);
  const synced = seen.filter(({ s }) => s.state === 'live' && !s.pending && !s.unconfirmed);
  assert.ok(synced.length, 'it says synced once the room has it');
  assert.ok(
    synced.every(({ has }) => has),
    'never synced before the room has the edit',
  );
  assert.ok(
    seen.some(({ s, has }) => !has && s.state === 'live' && s.pending?.includes(F)),
    'joined, the edit is said waiting until sent',
  );
  back.stop();
});

// UAT (#2042): a copy force-quit and opened again took about 68 s to sync, its socket open and silent for 71 s. The
// room had fenced numbers past the copy's own (hub/room.ts change: a number at or below the fence answered nothing),
// so its next change waited ANSWER_MS for an answer that never came, then said hello again. Here the fence is raised by
// a second process said to be the same copy (the app's earlier process still running, or a kept record behind the room).
test('a fence past the copy’s own numbers: its next change is answered at once, not after ANSWER_MS', async () => {
  const room = memoryRoom();
  const { one, b, two } = await setup(room, 'restart-fence', true);
  title(two, 'Zero');
  await idle(one, two);
  assert.ok(b.kept.copy, 'the copy keeps who it is');
  // another process as the same copy: the same kept record, its own folder
  const other = device(room, project({ 'moga.json': { name: 'empty' } }), 'restart-fence', true);
  other.kept.copy = structuredClone(b.kept.copy);
  const twin = other.run();
  await idle(one, two, twin);
  title(twin, 'One'); // raises the room's fence for this id past what `two` numbered
  await idle(one, two, twin);
  assert.equal(applications(room, 'One'), 1);
  const steps: Entry[] = [];
  const stop = addSink((e) => e.ev.startsWith('sync.') && steps.push(e));
  title(two, 'Two');
  await idle(one, two, twin);
  stop();
  assert.equal(applications(room, 'Two'), 1, 'answered and sent again under a number past the fence, well before ANSWER_MS');
  // the step log says where the time went: the change, the room ignoring its number, the change again and its answer
  const said = steps.filter((e) => e.data?.room === 'restart-fence').map((e) => e.ev);
  assert.deepEqual(said.slice(0, 4), ['sync.change', 'sync.ignored', 'sync.change', 'sync.answered']);
  assert.equal(read(one).meta.title, 'Two');
  one.stop();
  two.stop();
  twin.stop();
});

test('a failed copy save stops the send and reconnect retries the pending edit', async (t) => {
  const room = memoryRoom();
  let full = true;
  const c = new LiveSync(project({ [F]: start }), 'failed-save', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    keep: async () => {
      if (full) throw Error('disk full');
    },
  }).start();
  t.after(() => c.stop());
  await idle(c);
  assert.equal(c.state, 'error');
  assert.equal(room.saved.files[F], undefined);
  full = false;
  c.rejoin();
  await idle(c);
  assert.partialDeepStrictEqual(room.saved.files[F], start);
});
