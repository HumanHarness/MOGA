// Live sync under any order of events (docs/decisions/sync.md#atomic): several copies of one project editing at once,
// what the room sends arriving between their edits or not, sockets dropping; at the end every copy has the same project
// and no layer a copy added (and kept) is gone. Seeded, so a failing seed replays: SEEDS=200 COPIES=4 DROPS=1 for a
// longer run. formal/sync/Room.tla checks the same agreement for every order in a small model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import * as history from '../ops/history.ts';
import { Project } from '../ops/project.ts';
import { joinedAs, LOG, RoomCore, type FromRoom, type RoomStore, type Seen, type ToRoom } from '../hub/room.ts';
import { applyAll, type Applied, type Files } from '../core/sync-patch.ts';
const tick = () => new Promise((r) => setTimeout(r, 5));
async function settle() {
  for (let i = 0; i < 20; i++) await tick();
}

/** A room in memory; org: the project is that organization's, and a token `person:<id>` is one of its members. */
function memoryRoom(owner = 'u1', keep = LOG, org?: string) {
  let saved = {
    rev: 0,
    owner: null as string | null,
    files: {} as Files,
    seen: {} as Record<string, Seen>,
  };
  let log: Applied[] = [];
  /** Every change the room applied. */
  const all: Applied[] = [];
  const store: RoomStore = {
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied, seen) => {
      saved = {
        rev,
        owner: o,
        files: { ...saved.files, ...files },
        seen: { ...saved.seen, ...(seen ? { [seen[0]]: seen[1] } : {}) },
      };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log = [...log, structuredClone(applied)].slice(-keep);
      if (applied) all.push(structuredClone(applied));
    },
    ...(org ? { ownerOf: async () => org } : {}),
    since: async (rev) => {
      const out = log.filter((a) => a.rev > rev);
      return out[0]?.rev === rev + 1 ? out : null;
    },
  };
  let core = new RoomCore(store);
  /** What the room said to copies on hello, in order (state or catchup). */
  const joins: string[] = [];
  const sockets = new Map<string, { s: Socket; joined: boolean; up: boolean; device?: string }>();
  let chain = Promise.resolve();
  let n = 0;
  return {
    get core() {
      return core;
    },
    joins,
    applied: all,
    /** The Durable Object starts again: a new room from what it kept. */
    restart() {
      core = new RoomCore(store);
    },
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
      let name = id;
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
            const person = token?.startsWith('person:') ? token.slice(7) : null;
            const outsider = token?.startsWith('outsider:') ? token.slice(9) : null;
            const who =
              m.t === 'hello' || sockets.get(id)!.joined
                ? token === 'good'
                  ? { id: owner, admin: false }
                  : person && org
                    ? {
                        id: person,
                        admin: false,
                        orgs: { [org]: 'member' as const },
                      }
                    : person || outsider
                      ? { id: (person ?? outsider)!, admin: false }
                      : null
                : null;
            if (m.t === 'hello') sockets.get(id)!.device = m.device?.id;
            const out = await core.receive(m.t === 'hello' ? id : name, who, m, (d) => [...sockets.values()].some((x) => x.joined && x.device === d));
            if (m.t === 'hello') name = joinedAs(out) ?? id;
            if (m.t === 'hello') joins.push(...out.map((o) => o.msg.t));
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
/** Writes a file as an operation would, and tells the copy, as the web version's file system does. */
function write(sync: LiveSync, f: string, v: unknown) {
  const p = path.join(sync.dir, f);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  sync.noteWrite(p);
}

// a small seeded random
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
const start = {
  meta: { title: 'Launch' },
  scenes: [
    {
      id: 's1',
      layers: [
        { id: 'a', props: { x: 1 } },
        { id: 'b', props: { x: 2 } },
      ],
    },
    { id: 's2', layers: [] as { id: string; props: { x: number } }[] },
  ],
};
type Comp = typeof start;
const F = 'compositions/main.json';
function snapshot(dir: string) {
  const out: Record<string, unknown> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const rel = path.relative(dir, p);
      if (rel.startsWith('.moga') || rel.startsWith('history') || rel.startsWith('.')) continue;
      if (e.isDirectory()) walk(p);
      else out[rel] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

const SEEDS = Number(process.env.SEEDS ?? 12);
const COPIES = Number(process.env.COPIES ?? 3);
for (let seed = 1; seed <= SEEDS; seed++) {
  test(`seed ${seed}: every copy ends the same, and no layer a copy added and kept is lost`, async () => {
    const r = rng(seed);
    // PEOPLE: each copy is another member of the organization the project is in (several people, each with agents)
    const people = !!process.env.PEOPLE || seed % 2 === 0;
    const room = people ? memoryRoom('u1', LOG, 'org_team') : memoryRoom();
    const copies: LiveSync[] = [];
    for (let i = 0; i < COPIES; i++) {
      const files = i === 0 ? { 'moga.json': { name: 'P' }, [F]: start } : { 'moga.json': { name: 'empty' } };
      const token = people ? `person:p${i}` : 'good';
      const c = new LiveSync(project(files), 'room-0001', {
        token: () => token,
        connect: () => room.connect(token),
        gather: 0,
      });
      c.start();
      await settle();
      copies.push(c);
    }
    const added = new Map<string, number>(); // layer id -> copy that added it and keeps it
    let n = 0;
    for (let step = 0; step < 25; step++) {
      if (process.env.DROPS && r() < 0.06) room.drop();
      const k = Math.floor(r() * COPIES);
      const c = copies[k]!;
      const comp = JSON.parse(fs.readFileSync(path.join(c.dir, F), 'utf8')) as Comp;
      const op = r();
      const scene = comp.scenes[Math.floor(r() * comp.scenes.length)]!;
      if (op < 0.3) {
        const id = `n${seed}_${++n}`;
        scene.layers.push({ id, props: { x: n } });
        added.set(id, k);
      } else if (op < 0.45) {
        const mine = scene.layers.filter((l) => added.get(l.id) === k);
        if (mine.length) {
          const l = mine[Math.floor(r() * mine.length)]!;
          scene.layers = scene.layers.filter((x) => x !== l);
          added.delete(l.id);
        }
      } else if (op < 0.6) {
        scene.layers.reverse();
      } else if (op < 0.85) {
        const l = scene.layers[Math.floor(r() * scene.layers.length)];
        if (l) l.props.x = Math.floor(r() * 100);
      } else {
        comp.meta.title = `t${step}`;
      }
      write(c, F, comp);
      // let some or none of what is on its way arrive before the next edit
      const wait = Math.floor(r() * 4);
      for (let i = 0; i < wait; i++) await tick();
    }
    if (process.env.DROPS) await new Promise((res) => setTimeout(res, 2500));
    for (let i = 0; i < 60; i++) await tick();
    for (const c of copies) await c.idle?.();
    await settle();
    const snaps = copies.map((c) => snapshot(c.dir));
    for (const s of snaps.slice(1)) assert.deepEqual(s, snaps[0], 'copies differ');
    const end = JSON.parse(snaps[0]![F] as string) as Comp;
    const ids = new Set(end.scenes.flatMap((s) => s.layers.map((l) => l.id)));
    const lost = [...added.keys()].filter((id) => !ids.has(id));
    assert.deepEqual(lost, [], 'layers added and kept are gone');
    for (const c of copies) c.stop();
  });
}

test('a change that waits on the Hub for its media keeps its place: copies apply changes in the order the room did', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const files: Files = { 'a.json': { x: 0 } };
  const core = new RoomCore({
    load: async () => ({ rev: 0, owner: 'u', files: structuredClone(files) }),
    save: async () => {},
    since: async () => null,
    bytes: () => gate, // D1 + the owner's space: I/O that lets the Durable Object take the next message
  });
  const who = { id: 'u', admin: false };
  await core.receive('c1', who, { t: 'hello' });
  await core.receive('c2', who, { t: 'hello' });
  const bytes = { $bytes: { size: 1, sha256: 'h', chunks: ['k'] } };
  // copy 1: a video and x = 1, in one change; copy 2: x = 2
  const p1 = core.receive('c1', who, {
    t: 'change',
    seq: 1,
    changes: [
      { file: 'v.mp4', path: [], value: bytes },
      { file: 'a.json', path: ['x'], value: 1 },
    ],
  });
  await new Promise((r) => setTimeout(r, 5));
  const p2 = core.receive('c2', who, {
    t: 'change',
    seq: 1,
    changes: [{ file: 'a.json', path: ['x'], value: 2 }],
  });
  await new Promise((r) => setTimeout(r, 5));
  release();
  const out1 = await p1;
  const out2 = await p2;
  const sent = [...out1, ...out2].map((o) => o.msg as Applied).sort((a, b) => a.rev - b.rev);
  // every copy applies what the room sends, in revision order
  const copy = structuredClone(files);
  for (const m of sent) applyAll(copy, m.changes);
  const fresh = (await core.receive('c3', who, { t: 'hello' }))[0]!.msg as {
    files: Files;
  };
  assert.deepEqual(copy['a.json'], fresh.files['a.json']);
});

test('people of the organization a project is in join its room; someone else is turned away', async () => {
  const room = memoryRoom('u1', LOG, 'org_team');
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [F]: start }), 'room-0002', {
    token: () => 'person:ana',
    connect: () => room.connect('person:ana'),
    gather: 0,
  });
  one.start();
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0002', {
    token: () => 'person:bo',
    connect: () => room.connect('person:bo'),
    gather: 0,
  });
  two.start();
  await settle();
  assert.equal(two.status().state, 'live');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(two.dir, F), 'utf8')), start);
  const away = memoryRoom('u1', LOG, 'org_other');
  const three = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0003', {
    token: () => 'person:cy',
    connect: () => away.connect('person:cy'),
    gather: 0,
  });
  three.start();
  await settle();
  assert.equal(three.status().state, 'live', 'a member of org_other joins its room');
  const stranger = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0002', {
    token: () => 'person:eve',
    connect: () => room.connect('stranger'),
    gather: 0,
  });
  stranger.start();
  await settle();
  assert.equal(stranger.status().state, 'error', 'someone outside the organization is turned away');
  for (const c of [one, two, three, stranger]) c.stop();
});

test('several agents writing one copy at once under its lock, and another device meanwhile: every edit lands, the copies agree', async () => {
  const room = memoryRoom();
  const lock = (dir: string) => (fn: () => unknown) => history.exclusiveAfter(dir, fn) as Promise<never>;
  const dirA = project({ 'moga.json': { name: 'P' }, [F]: start });
  const one = new LiveSync(dirA, 'room-0004', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    lock: lock(dirA),
  });
  one.start();
  await settle();
  const dirB = project({ 'moga.json': { name: 'empty' } });
  const two = new LiveSync(dirB, 'room-0004', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    lock: lock(dirB),
  });
  two.start();
  await settle();
  // an agent's edit, as an operation makes it: read, change, write, under the project's lock
  const edit = (c: LiveSync, dir: string, fn: (comp: Comp) => void) =>
    history.exclusiveDir(dir, async () => {
      const comp = JSON.parse(fs.readFileSync(path.join(dir, F), 'utf8')) as Comp;
      await tick();
      fn(comp);
      write(c, F, comp);
    });
  const agents = ['ag1', 'ag2', 'ag3'];
  await Promise.all([
    ...agents.flatMap((ag) => [1, 2, 3].map((k) => edit(one, dirA, (c) => c.scenes[1]!.layers.push({ id: `${ag}-${k}`, props: { x: k } })))),
    ...[1, 2, 3].map((k) => edit(two, dirB, (c) => c.scenes[0]!.layers.push({ id: `b-${k}`, props: { x: k } }))),
    edit(two, dirB, (c) => (c.meta.title = 'from b')),
  ]);
  for (let i = 0; i < 80; i++) await tick();
  const a = snapshot(dirA);
  assert.deepEqual(snapshot(dirB), a);
  const end = JSON.parse(a[F] as string) as Comp;
  const ids = end.scenes.flatMap((s) => s.layers.map((l) => l.id));
  for (const ag of agents) for (const k of [1, 2, 3]) assert.ok(ids.includes(`${ag}-${k}`), `${ag}-${k} landed`);
  for (const k of [1, 2, 3]) assert.ok(ids.includes(`b-${k}`), `b-${k} landed`);
  assert.equal(end.meta.title, 'from b');
  one.stop();
  two.stop();
});

test('an undo made while the room has not yet answered the change it takes back is kept, and its redo still works (#607)', async () => {
  const room = memoryRoom();
  const lock = (dir: string) => (fn: () => unknown) => history.exclusiveAfter(dir, fn) as Promise<never>;
  const dirA = project({ 'moga.json': { name: 'P' }, [F]: start });
  const one = new LiveSync(dirA, 'room-0005', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    lock: lock(dirA),
  });
  one.start();
  await settle();
  // copy B, whose messages from the room can be held back: what the room answers arrives when the test says
  const dirB = project({ 'moga.json': { name: 'empty' } });
  const pB = new Project(dirB);
  let hold = false;
  const held: { data: unknown }[] = [];
  let toB: Socket | null = null;
  const two = new LiveSync(dirB, 'room-0005', {
    token: () => 'good',
    connect: () => {
      const inner = room.connect('good');
      const outer: Socket = {
        send: (t) => inner.send(t),
        close: () => inner.close(),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      inner.onopen = () => outer.onopen?.();
      inner.onclose = () => outer.onclose?.();
      inner.onerror = (e) => outer.onerror?.(e);
      inner.onmessage = (e) => (hold ? held.push(e) : outer.onmessage?.(e));
      toB = outer;
      return outer;
    },
    gather: 0,
    lock: lock(dirB),
    commit: (from) => {
      if (!history.head(pB)) history.checkpoint(pB);
      else
        history.record(pB, {
          author: { kind: 'person' },
          op: 'sync',
          message: '另一台设备的修改',
          synced: true,
          ...(from?.device ? { device: from.device } : {}),
        });
    },
  });
  two.start();
  await settle();
  assert.ok(fs.existsSync(path.join(dirB, F)));
  const person = { kind: 'person' as const };
  // B deletes main; the room applies it, and its answer to B is held back
  hold = true;
  await history.exclusiveDir(dirB, () => history.around(pB, { author: person, op: 'delete', message: '删除 main' }, () => fs.rmSync(path.join(dirB, F))));
  two.noteWrite(path.join(dirB, F));
  await settle();
  assert.equal(fs.existsSync(path.join(dirA, F)), false, 'A saw the delete');
  assert.ok(held.length, 'the room answered B');
  // B undoes before it hears the room's answer
  await history.exclusiveDir(dirB, () => history.undo(pB, person));
  two.noteWrite(path.join(dirB, F));
  hold = false;
  for (const e of held.splice(0)) toB!.onmessage?.(e);
  await settle();
  assert.ok(fs.existsSync(path.join(dirB, F)), 'B keeps its undo');
  assert.ok(fs.existsSync(path.join(dirA, F)), 'A sees main come back');
  // and B can redo it
  await history.exclusiveDir(dirB, () => history.redo(pB, person));
  two.noteWrite(path.join(dirB, F));
  await settle();
  assert.equal(fs.existsSync(path.join(dirB, F)), false);
  assert.equal(fs.existsSync(path.join(dirA, F)), false, 'A sees the redo');
  one.stop();
  two.stop();
});

// A dropped socket while this copy's change is on its way (docs/decisions/sync.md#reconnect): the room may or may not
// have applied it, and the hello's answer says which. formal/sync/Room.tla (Reconnect.cfg) finds each of these on the
// code before.

/** A copy whose socket the test controls: what it sends can be held (never reaching the room), what the room sends it
 * can be held, and its socket cut. */
function gated(room: ReturnType<typeof memoryRoom>, dir: string, name: string) {
  const g = {
    up: false,
    down: false,
    inner: null as Socket | null,
    sync: null as unknown as LiveSync,
  };
  g.sync = new LiveSync(dir, name, {
    token: () => 'good',
    connect: () => {
      const inner = room.connect('good');
      const outer: Socket = {
        send: (t) => !g.up && inner.send(t),
        close: () => inner.close(),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      inner.onopen = () => outer.onopen?.();
      inner.onclose = () => outer.onclose?.();
      inner.onmessage = (e) => !g.down && outer.onmessage?.(e);
      g.inner = inner;
      return outer;
    },
    gather: 0,
  });
  return {
    sync: g.sync,
    hold(up: boolean, down: boolean) {
      g.up = up;
      g.down = down;
    },
    /** The network drops this copy's socket; what was held is lost. */
    cut() {
      g.inner!.close();
      g.up = g.down = false;
    },
  };
}
const read = (c: LiveSync) => JSON.parse(fs.readFileSync(path.join(c.dir, F), 'utf8')) as Comp;
const title = (c: LiveSync, t: string) => write(c, F, { ...read(c), meta: { title: t } });
/** Back after the reconnect's wait (1 s) and everything said. */
async function back(...cs: LiveSync[]) {
  await new Promise((r) => setTimeout(r, 1300));
  for (let i = 0; i < 3; i++) {
    await settle();
    for (const c of cs) await c.idle();
  }
}
async function pair(room: ReturnType<typeof memoryRoom>, name: string) {
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [F]: start }), name, { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  one.start();
  await settle();
  const two = gated(room, project({ 'moga.json': { name: 'empty' } }), name);
  two.sync.start();
  await settle();
  assert.equal(read(two.sync).meta.title, 'Launch');
  return { one, two };
}
/** How many changes the room applied that set the title to t. */
const applications = (room: ReturnType<typeof memoryRoom>, t: string) =>
  room.applied.filter((a) => a.changes.some((c) => 'value' in c && JSON.stringify(c.value ?? null).includes(`"${t}"`))).length;

for (const restart of [false, true])
  test(`the room applied a change, the socket dropped before its answer came, and the copy undid it: the undo is kept${restart ? ' (the room restarted meanwhile)' : ''}`, async () => {
    const room = memoryRoom();
    const { one, two } = await pair(room, `room-r1${restart ? 'b' : 'a'}`);
    two.hold(false, true);
    title(two.sync, 'Mine');
    await settle();
    assert.equal(read(one).meta.title, 'Mine', 'the room applied it');
    two.cut();
    title(two.sync, 'Launch'); // the undo, made while offline
    if (restart) room.restart();
    await back(one, two.sync);
    assert.equal(read(two.sync).meta.title, 'Launch', 'B keeps its undo');
    assert.equal(read(one).meta.title, 'Launch', 'A sees the undo');
    assert.equal(applications(room, 'Mine'), 1, 'the change was applied once');
    one.stop();
    two.sync.stop();
  });

// catchup: the room still has every change since; state: it keeps too few, and sends the whole project
for (const keep of [LOG, 1])
  test(`the room applied a change, the socket dropped before its answer came, and another copy changed it since: the change is not sent again (${keep === LOG ? 'catchup' : 'state'})`, async () => {
    const room = memoryRoom('u1', keep);
    const { one, two } = await pair(room, `room-r2${keep}`);
    two.hold(false, true);
    title(two.sync, 'Mine');
    await settle();
    two.cut();
    title(one, 'Theirs'); // later, in the room's order
    await settle();
    await back(one, two.sync);
    assert.equal(read(two.sync).meta.title, 'Theirs', 'B takes the later change');
    assert.equal(read(one).meta.title, 'Theirs', 'A keeps its later change');
    assert.equal(applications(room, 'Mine'), 1, 'applied once, never again over the later one');
    one.stop();
    two.sync.stop();
  });

test('the socket dropped before the room had the change: it is sent once back, or not at all when undone meanwhile', async () => {
  const room = memoryRoom();
  const { one, two } = await pair(room, 'room-r3');
  two.hold(true, false);
  title(two.sync, 'Lost');
  await settle();
  assert.equal(read(one).meta.title, 'Launch', 'the room never had it');
  two.cut();
  await back(one, two.sync);
  assert.equal(read(one).meta.title, 'Lost', 'sent again once back');
  assert.equal(applications(room, 'Lost'), 1);
  // again, undone while offline: nothing to send
  two.hold(true, false);
  title(two.sync, 'Gone');
  await settle();
  two.cut();
  title(two.sync, 'Lost');
  await back(one, two.sync);
  assert.equal(read(one).meta.title, 'Lost');
  assert.equal(read(two.sync).meta.title, 'Lost');
  assert.equal(applications(room, 'Gone'), 0, 'an undone change the room never had is never applied');
  one.stop();
  two.sync.stop();
});

test('the room applies a copy number once: a resend is ignored, and so is a change still on its way on a socket the copy gave up', async () => {
  const room = memoryRoom('u');
  const who = { id: 'u', admin: false };
  const change = (seq: number, title: string) => ({
    t: 'change' as const,
    seq,
    changes: [{ file: 'moga.json', path: ['title'], value: title }],
  });
  const hello = await room.core.receive('s1', who, {
    t: 'hello',
    copy: 'copy-aaaaaaaa',
    seq: 0,
  });
  assert.equal(joinedAs(hello), 'copy-aaaaaaaa');
  assert.equal((hello[0]!.msg as { last?: number }).last, 0);
  assert.equal((await room.core.receive('copy-aaaaaaaa', who, change(1, 'a'))).length, 1);
  assert.deepEqual(await room.core.receive('copy-aaaaaaaa', who, change(1, 'a')), [], 'the same number again');
  // back on a new socket having given number 2 (lost, or still on its way on the old socket)
  room.restart();
  const again = await room.core.receive('s2', who, {
    t: 'hello',
    copy: 'copy-aaaaaaaa',
    seq: 2,
    rev: 1,
  });
  assert.equal((again[0]!.msg as { last?: number }).last, 1, 'the room applied 1, not 2');
  assert.deepEqual(await room.core.receive('copy-aaaaaaaa', who, change(2, 'late')), [], 'number 2 arriving late is never applied');
  const three = await room.core.receive('copy-aaaaaaaa', who, change(3, 'b'));
  assert.equal((three[0]!.msg as Applied).rev, 2);
  // someone else saying hello with that id is not named by it
  const other = await room.core.receive('s3', { id: 'v', admin: true }, { t: 'hello', copy: 'copy-aaaaaaaa', seq: 9 });
  assert.equal(joinedAs(other), 's3');
});
