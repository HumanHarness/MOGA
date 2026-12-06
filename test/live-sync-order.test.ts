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
import { LOG, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { applyAll, type Applied, type Files } from '../core/sync-patch.ts';
const tick = () => new Promise((r) => setTimeout(r, 5));
async function settle() {
  for (let i = 0; i < 20; i++) await tick();
}

function memoryRoom(owner = 'u1', keep = LOG) {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  let log: Applied[] = [];
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log = [...log, structuredClone(applied)].slice(-keep);
    },
    since: async (rev) => {
      const out = log.filter((a) => a.rev > rev);
      return out[0]?.rev === rev + 1 ? out : null;
    },
  });
  /** What the room said to copies on hello, in order (state or catchup). */
  const joins: string[] = [];
  const sockets = new Map<string, { s: Socket; joined: boolean; up: boolean; device?: string }>();
  let chain = Promise.resolve();
  let n = 0;
  return {
    core,
    joins,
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
            if (m.t === 'hello') sockets.get(id)!.device = m.device?.id;
            const out = await core.receive(id, who, m, (d) => [...sockets.values()].some((x) => x.joined && x.device === d));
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
    const room = memoryRoom();
    const copies: LiveSync[] = [];
    for (let i = 0; i < COPIES; i++) {
      const files = i === 0 ? { 'moga.json': { name: 'P' }, [F]: start } : { 'moga.json': { name: 'empty' } };
      const c = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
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
  const p2 = core.receive('c2', who, { t: 'change', seq: 1, changes: [{ file: 'a.json', path: ['x'], value: 2 }] });
  await new Promise((r) => setTimeout(r, 5));
  release();
  const out1 = await p1;
  const out2 = await p2;
  const sent = [...out1, ...out2].map((o) => o.msg as Applied).sort((a, b) => a.rev - b.rev);
  // every copy applies what the room sends, in revision order
  const copy = structuredClone(files);
  for (const m of sent) applyAll(copy, m.changes);
  const fresh = (await core.receive('c3', who, { t: 'hello' }))[0]!.msg as { files: Files };
  assert.deepEqual(copy['a.json'], fresh.files['a.json']);
});
