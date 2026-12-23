import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync } from '../ops/live-sync.ts';
import * as history from '../ops/history.ts';
import { Project } from '../ops/project.ts';
import { F, memoryRoom, project, rng, settle, snapshot, tick, write, virtualClock, wait } from './live-room.ts';

virtualClock();

// Keyframes (docs/decisions/sync.md#keyframes): an element's keyframes are its `anim`, an array of segments with no id
// of their own. Editing one value's keyframes (set_param, the Studio's keyframe popover) rewrites that value's segments
// and leaves the others as they are on this copy's disk. formal/keys/Keyframes.tla (Before.cfg) finds the first of these
// on the code before: the whole array went as one value, so the later of two edits to different values put back the
// other value's keyframes as its copy had last seen them.

type Seg = {
  prop: string;
  from?: unknown;
  to: unknown;
  at: number;
  dur?: number;
};
type KeyComp = {
  meta: { title: string };
  scenes: {
    id: string;
    layers: { id: string; props: Record<string, unknown>; anim?: Seg[] }[];
  }[];
};
const keyStart = (anim?: Seg[]): KeyComp => ({
  meta: { title: 'Keys' },
  scenes: [
    {
      id: 's1',
      layers: [{ id: 'card', props: { x: 0, opacity: 1 }, ...(anim ? { anim } : {}) }],
    },
  ],
});
/** One value's keyframes rewritten as set_param writes them: that prop's segments taken out, the new ones appended. */
function keyEdit(c: LiveSync, prop: string, segs: Seg[]) {
  const comp = JSON.parse(fs.readFileSync(path.join(c.dir, F), 'utf8')) as KeyComp;
  const el = comp.scenes[0]!.layers[0]!;
  el.anim = [...(el.anim ?? []).filter((g) => g.prop !== prop), ...segs];
  if (!el.anim.length) delete el.anim;
  write(c, F, comp);
}
const animOf = (dir: string) => (JSON.parse(fs.readFileSync(path.join(dir, F), 'utf8')) as KeyComp).scenes[0]!.layers[0]!.anim;
async function twoCopies(name: string, comp: KeyComp) {
  const room = memoryRoom();
  const copy = (files: Record<string, unknown>) => {
    const c = new LiveSync(project(files), name, {
      token: () => 'good',
      connect: () => room.connect('good'),
      gather: 0,
    });
    c.start();
    return c;
  };
  const one = copy({ 'moga.json': { name: 'P' }, [F]: comp });
  await settle();
  const two = copy({ 'moga.json': { name: 'empty' } });
  await settle();
  return { room, one, two };
}
const byProp = (anim: Seg[] | undefined) =>
  Object.fromEntries([...new Set((anim ?? []).map((g) => g.prop))].map((p) => [p, (anim ?? []).filter((g) => g.prop === p)]));

test('keyframes: two devices keying different values of one element at once keep both', async () => {
  const { one, two } = await twoCopies('room-k001', keyStart([{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]));
  // before either hears the other: one moves opacity's keyframe, two keys x
  keyEdit(one, 'opacity', [{ prop: 'opacity', from: 0, to: 0.5, at: 0, dur: 1 }]);
  keyEdit(two, 'x', [{ prop: 'x', from: 0, to: 300, at: 0.5, dur: 1 }]);
  await settle();
  assert.deepEqual(byProp(animOf(one.dir)), byProp(animOf(two.dir)), 'copies agree');
  const end = byProp(animOf(one.dir));
  assert.equal(end.opacity?.[0]?.to, 0.5, "one's opacity keyframe kept");
  assert.equal(end.x?.[0]?.to, 300, "two's x keyframe kept");
  assert.deepEqual(snapshot(one.dir)[F], snapshot(two.dir)[F]);
  one.stop();
  two.stop();
});

test('keyframes: the first keyframes of an element, added on two devices at once, are both kept', async () => {
  const { one, two } = await twoCopies('room-k002', keyStart());
  keyEdit(one, 'opacity', [{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]);
  keyEdit(two, 'x', [{ prop: 'x', from: 0, to: 300, at: 0, dur: 1 }]);
  await settle();
  const end = byProp(animOf(one.dir));
  assert.deepEqual(Object.keys(end).sort(), ['opacity', 'x']);
  assert.deepEqual(snapshot(one.dir)[F], snapshot(two.dir)[F]);
  one.stop();
  two.stop();
});

test("keyframes: a value's last keyframe removed on one device while another keys a second value keeps the second", async () => {
  const { one, two } = await twoCopies('room-k003', keyStart([{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]));
  keyEdit(one, 'opacity', []); // anim goes: nothing left
  keyEdit(two, 'x', [{ prop: 'x', from: 0, to: 300, at: 0, dur: 1 }]);
  await settle();
  const end = byProp(animOf(one.dir));
  assert.deepEqual(Object.keys(end), ['x']);
  assert.deepEqual(snapshot(one.dir)[F], snapshot(two.dir)[F]);
  one.stop();
  two.stop();
});

test("keyframes: undoing a keyframe edit leaves another device's later edit of another value", async () => {
  const room = memoryRoom();
  const lock = (dir: string) => (fn: () => unknown) => history.exclusiveAfter(dir, fn) as Promise<never>;
  const dirA = project({
    'moga.json': { name: 'P' },
    [F]: keyStart([{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]),
  });
  const pA = new Project(dirA);
  const one = new LiveSync(dirA, 'room-k004', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    lock: lock(dirA),
    commit: (from) => {
      if (!history.head(pA)) history.checkpoint(pA);
      else
        history.record(pA, {
          author: { kind: 'person' },
          op: 'sync',
          message: '另一台设备的修改',
          synced: true,
          ...(from?.device ? { device: from.device } : {}),
        });
    },
  });
  one.start();
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-k004', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await settle();
  history.checkpoint(pA);
  const person = { kind: 'person' as const };
  // A eases opacity (a commit of its own), then B keys x, then A undoes its edit
  await history.exclusiveDir(dirA, () =>
    history.around(pA, { author: person, op: 'set_param', message: 'opacity' }, () =>
      keyEdit(one, 'opacity', [{ prop: 'opacity', from: 0, to: 0.2, at: 0, dur: 1 }]),
    ),
  );
  await settle();
  keyEdit(two, 'x', [{ prop: 'x', from: 0, to: 300, at: 0, dur: 1 }]);
  await settle();
  assert.equal(byProp(animOf(dirA)).x?.[0]?.to, 300, 'A has B’s x');
  await history.exclusiveDir(dirA, () => history.undo(pA, person));
  one.noteWrite(path.join(dirA, F));
  await settle();
  const end = byProp(animOf(dirA));
  assert.equal(end.opacity?.[0]?.to, 1, 'the undo took opacity back');
  assert.equal(end.x?.[0]?.to, 300, "B's x stays");
  assert.deepEqual(snapshot(two.dir)[F], snapshot(dirA)[F]);
  one.stop();
  two.stop();
});

// Seeded: copies key, move and clear values of the layers' keyframes at once, some of them from before (they say an
// element's keyframes as one value and hear them so); at the end every copy has the same project and, among the new
// copies, no value's keyframes a copy set last are lost. KEY_SEEDS=200 for a longer run.
const KEY_SEEDS = Number(process.env.KEY_SEEDS ?? 8);
for (let seed = 1; seed <= KEY_SEEDS; seed++) {
  test(`keyframes seed ${seed}: copies new and old end the same; new copies never lose another value's keyframes`, async () => {
    const r = rng(seed * 7919);
    const room = memoryRoom();
    const olds = seed % 2 === 0 ? new Set([2]) : new Set<number>();
    const copies: LiveSync[] = [];
    for (let i = 0; i < 3; i++) {
      const files =
        i === 0
          ? {
              'moga.json': { name: 'P' },
              [F]: keyStart([{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]),
            }
          : { 'moga.json': { name: 'empty' } };
      const c = new LiveSync(project(files), 'room-k100', {
        token: () => 'good',
        connect: () => room.connect('good', olds.has(i)),
        gather: 0,
      });
      c.start();
      await settle();
      copies.push(c);
    }
    const props = ['x', 'y', 'opacity', 'scale'];
    /** Per prop, each copy's last edit of it: the end is one of these (or the start, for a value nobody edited). */
    const latest = new Map<string, Map<number, Seg[]>>();
    for (let step = 0; step < 20; step++) {
      const k = Math.floor(r() * copies.length);
      const prop = props[Math.floor(r() * props.length)]!;
      const op = r();
      const segs: Seg[] =
        op < 0.15
          ? []
          : [
              {
                prop,
                from: 0,
                to: Math.floor(r() * 100),
                at: Math.floor(r() * 3),
                dur: 1,
              },
              ...(op > 0.7 ? [{ prop, to: 5, at: 2 }] : []),
            ];
      keyEdit(copies[k]!, prop, segs);
      if (!latest.has(prop)) latest.set(prop, new Map());
      latest.get(prop)!.set(k, segs);
      const wait = Math.floor(r() * 3);
      for (let i = 0; i < wait; i++) await tick();
    }
    for (let i = 0; i < 60; i++) await tick();
    for (const c of copies) await c.idle?.();
    await settle();
    const snaps = copies.map((c) => snapshot(c.dir)[F]);
    for (const s of snaps.slice(1)) assert.deepEqual(s, snaps[0], 'copies differ');
    // with new copies only: each value's keyframes are the last edit of it some copy made, never keyframes put back by
    // another value's edit
    const end = byProp(animOf(copies[0]!.dir));
    if (!olds.size)
      for (const p of props) {
        const want = latest.get(p);
        const got = end[p] ?? [];
        if (!want)
          assert.deepEqual(
            got,
            byProp(keyStart([{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]).scenes[0]!.layers[0]!.anim)[p] ?? [],
            `${p}: nobody edited it`,
          );
        else
          assert.ok(
            [...want.values()].some((w) => JSON.stringify(w) === JSON.stringify(got)),
            `${p}: ${JSON.stringify(got)} is no copy's last edit of it`,
          );
      }
    for (const c of copies) c.stop();
  });
}

test('keyframes: a copy from before keeps in step: it hears the whole keyframes, and a catch-up with keyframes said per value comes as the whole project', async () => {
  const room = memoryRoom();
  const mk = (files: Record<string, unknown>, old: boolean) => {
    const c = new LiveSync(project(files), 'room-k005', {
      token: () => 'good',
      connect: () => room.connect('good', old),
      gather: 0,
    });
    c.start();
    return c;
  };
  const one = mk(
    {
      'moga.json': { name: 'P' },
      [F]: keyStart([{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }]),
    },
    false,
  );
  await settle();
  const old = mk({ 'moga.json': { name: 'empty' } }, true);
  await settle();
  keyEdit(one, 'x', [{ prop: 'x', from: 0, to: 300, at: 0, dur: 1 }]);
  await settle();
  assert.deepEqual(snapshot(old.dir)[F], snapshot(one.dir)[F], 'the old copy has the new keyframes');
  // the old copy keys a value: as one value, and the new copy has it
  keyEdit(old, 'scale', [{ prop: 'scale', from: 1, to: 2, at: 0, dur: 1 }]);
  await settle();
  assert.deepEqual(snapshot(one.dir)[F], snapshot(old.dir)[F]);
  assert.deepEqual(Object.keys(byProp(animOf(one.dir))).sort(), ['opacity', 'scale', 'x']);
  // a copy that heard no keys from its room (a room from before) says an element's keyframes as one value
  const scale = room.applied.flatMap((a) => a.changes).filter((c) => JSON.stringify(c).includes('"scale"'));
  assert.ok(scale.length && scale.every((c) => !c.path.some((x) => x.startsWith('@')) && c.path.at(-1) === 'anim'), JSON.stringify(scale));
  // the socket drops; meanwhile the new copy keys again; the old copy comes back and is caught up whole
  room.drop();
  await settle();
  keyEdit(one, 'y', [{ prop: 'y', from: 0, to: 50, at: 0, dur: 1 }]);
  await wait(2500);
  await settle();
  assert.deepEqual(snapshot(old.dir)[F], snapshot(one.dir)[F]);
  assert.deepEqual(Object.keys(byProp(animOf(old.dir))).sort(), ['opacity', 'scale', 'x', 'y']);
  assert.ok(room.joins.includes('state'), 'a copy from before was caught up with the whole project');
  one.stop();
  old.stop();
});
