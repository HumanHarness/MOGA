// #2044. Two copies record interleaved stretches of one property while away from the room: A records
// ranges 1 and 3, B records ranges 2 and 4, both from the same revision. Each copy sends everything it
// recorded as one change. The room keeps both (each batch is a list of stretches, core/keyframe-merge.ts);
// where stretches clash it replaces the whole value, says so itself and keeps the replaced value in its
// storage to put back (hub/room-kept.ts). Model: formal/keys/Interleaved.tla.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { applyTake, type PerformanceInput } from '../core/performance-keys.ts';
import { stopsOf, valueAt } from '../core/tsx-values.ts';
import { applyAll, diff, formatFile, independentCurves, type Applied, type Change, type Kept } from '../core/sync-patch.ts';
import { durableStore } from '../hub/room-store.ts';
import { fresh, KEPT_BYTES, KEPT_CHANGE_BYTES, KEPT_FOR, KEPT_PER_CHANGE, KEPT_TOTAL_BYTES, replaced } from '../hub/room-kept.ts';
import { restoreInto } from '../ops/live-sync.ts';
import { overlap, Overs, putBackKept } from '../ops/live-over.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { schedules } from './collaboration-seeds.ts';
import { member, ready, until, file, type Member } from './collaboration-member.ts';
import { memoryRoom, virtualClock } from './live-room.ts';

virtualClock();

const mapping = { element: 'bar', attr: 'x', channel: 'x', high: 200 } as const;
const stroke = (from: number, to: number, x: number): PerformanceInput['takes'][number] => ({
  from,
  to,
  points: [
    { ms: from, kind: 'down', x, y: 0 },
    { ms: to - 50.25, kind: 'move', x: 0.55, y: 1 },
    { ms: to, kind: 'up', x: 0, y: 1 },
  ],
});
const base = '{[{at: 0, value: 0}, {at: 3, value: 90}]}';
const ranges = [stroke(200, 500, 1), stroke(800, 1100, 0.8), stroke(1400, 1700, 0.6), stroke(2000, 2300, 0.4)];
const record = (src: string, ids: number[], from = ranges) => ids.reduce((s, i) => applyTake(s, from[i], mapping, 30), src);

// Every frame at 30 fps, and each range edge a millisecond either side.
const times = [
  ...Array.from({ length: 91 }, (_, f) => f / 30),
  ...ranges.flatMap((r) => [r.from, r.to].flatMap((ms) => [(ms - 1) / 1000, ms / 1000, (ms + 1) / 1000])),
].sort((a, b) => a - b);
const curve = (src: string) => times.map((t) => valueAt(stopsOf(src, 30)!, t));
const subsets = Array.from({ length: 16 }, (_, n) => [0, 1, 2, 3].filter((i) => n & (1 << i)));
/** Which recorded ranges a value plays, frame by frame: 'r0+2' is ranges 1 and 3 over the base ('other' if none fits). */
function plays(src: string): string {
  const got = curve(src);
  for (const ids of subsets)
    if (curve(record(base, ids)).every((x, i) => Math.abs(x - got[i]) <= 1e-6 * Math.max(1, Math.abs(x)))) return 'r' + (ids.join('+') || '-');
  return 'other';
}

type Room = ReturnType<typeof memoryRoom>;
const roomX = (room: Room) => parseTsx(formatFile(file, room.saved.files[file])).root[0].children[0].children[0].attrs.x as string;
const take = (m: Member, i: number) => m.run('apply_take', { path: file, take: ranges[i], targets: [mapping] });
const attr = (x: string) => ({ attrs: { x } });
const change = (from: string, to: string, o?: { keys: boolean }) => diff(file, attr(from), attr(to), [], o);

async function start(t: TestContext) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const a = member(t, room, 'A', true, { device: true });
  await ready(room, [a], 1);
  const target = path.join(a.dir, file);
  const src = fs
    .readFileSync(target, 'utf8')
    .replace('x={0}', 'x=' + base)
    .replace('</Layer>', `<Draw id="draw" in={[ref('bar')]} /><Output id="out" in={ref('draw')} /></Layer>`);
  fs.writeFileSync(target, src);
  a.sync.noteWrite(target);
  await ready(room, [a], 2);
  const b = member(t, room, 'B', false, { device: true });
  await ready(room, [a, b], 2);
  return { room, a, b };
}

/** Both copies go offline (their sync stops) and record their two ranges, two commits each. */
async function away(a: Member, b: Member) {
  for (const m of [a, b]) m.sync.stop();
  for (const i of [0, 2]) await take(a, i);
  for (const i of [1, 3]) await take(b, i);
}

/** heard: the later copy reconnects after the earlier batch landed and hears it before sending its own.
 * flight: both batches are on their way before either copy hears the other's.
 * ack: as flight, and the earlier copy's acknowledgement is lost (it restarts while its change is unsure), and the
 * room starts again from its storage. */
type Mode = 'heard' | 'flight' | 'ack';

/** Both batches reach the room, the early one first, in the given way. */
async function land(room: Room, early: Member, late: Member, mode: Mode, rev: number) {
  const members = [early, late];
  if (mode === 'heard') {
    early.restart();
    await ready(room, [early], rev + 1);
    late.restart();
    await ready(room, members, rev + 2);
    return;
  }
  for (const m of members) {
    m.hold(true);
    m.restart();
  }
  await until(members, () => members.every((m) => m.up.length === 1));
  early.up.shift()!();
  await until(members, () => room.saved.rev === rev + 1);
  late.up.shift()!();
  await until(members, () => room.saved.rev === rev + 2);
  if (mode === 'ack') {
    early.restart();
    room.restart();
  }
  for (const m of members) m.hold(false);
  await ready(room, members, rev + 2);
}

const curveAt = (src: string, t: number) => valueAt(stopsOf(src, 30)!, t);
const ids = (s: number[]) => 'r' + ([...s].sort().join('+') || '-');

for (const mode of ['heard', 'flight', 'ack'] as Mode[])
  for (const aFirst of [true, false]) {
    test(`interleaved offline batches (${mode}, ${aFirst ? 'A' : 'B'} lands first) keep both, and each undo takes back only its own`, async (t) => {
      const { room, a, b } = await start(t);
      const members = [a, b];
      const [early, late] = aFirst ? [a, b] : [b, a];
      await away(a, b);
      await land(room, early, late, mode, 2);
      // one change per copy, both kept
      assert.equal(room.applied.length, 4);
      assert.equal(plays(roomX(room)), 'r0+1+2+3');
      for (const m of members) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
      // nothing was replaced: nobody is told, nothing is kept
      for (const m of members) assert.equal(m.sync.status().over, undefined);
      assert.equal(room.applied.at(-1)!.over, undefined);
      assert.deepEqual(room.saved.kept, []);
      const cold = member(t, room, 'C');
      const all = [...members, cold];
      await ready(room, all, 4);
      const both = record(base, [0, 1, 2, 3]);
      // inside each range and one frame either side of each edge (compile snaps to frames; at an edge frame
      // itself the engine and valueAt order two stops at one time differently, so plays() covers the edges)
      for (const frame of [5, 7, 10, 14, 16, 23, 25, 28, 32, 34, 41, 43, 46, 50, 52, 59, 61, 64, 68, 70]) {
        const time = frame / 30;
        const props = await tsxProps(cold.dir, file, 'bar', time);
        assert.ok(Array.isArray(props));
        const got = props.find((p) => p.name === 'x')?.value as number;
        assert.ok(Math.abs(got - valueAt(stopsOf(both, 30)!, time)) < 1e-9, `frame ${frame}: ${got}`);
      }
      // each author's undo takes back only its own last recording, whichever landed first
      const [e, l] = aFirst
        ? [
            [0, 2],
            [1, 3],
          ]
        : [
            [1, 3],
            [0, 2],
          ];
      await early.run('undo');
      await ready(room, all, 5);
      assert.equal(plays(roomX(room)), ids([0, 1, 2, 3].filter((i) => i !== e[1])));
      await late.run('undo');
      await ready(room, all, 6);
      assert.equal(plays(roomX(room)), ids([e[0], l[0]]));
      for (const m of all) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
    });
  }

test('two plain values set at the same moment in flight: the room says which it replaced and keeps it past a restart', async (t) => {
  const { room, a, b } = await start(t);
  const members = [a, b];
  for (const m of members) m.hold(true);
  await a.run('set_tsx_attrs', { path: file, sets: [{ element: 'bar', attr: 'x', value: '{5}' }] });
  await b.run('set_tsx_attrs', { path: file, sets: [{ element: 'bar', attr: 'x', value: '{7}' }] });
  await until(members, () => members.every((m) => m.up.length === 1));
  a.up.shift()!();
  await until(members, () => room.saved.rev === 3);
  b.up.shift()!();
  await until(members, () => room.saved.rev === 4);
  for (const m of members) m.hold(false);
  await ready(room, members, 4);
  assert.equal(roomX(room), '{7}');
  // neither sender knew; the room said it (sync.md#offline)
  assert.deepEqual(
    room.applied.at(-1)!.over?.map((o) => [o.file, o.path.at(-1), o.device?.id]),
    [[file, 'x', 'A']],
  );
  assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true, ids: ['4.0'] });
  assert.deepEqual(b.sync.status().over, { n: 1, by: ['A'], mine: false, ids: ['4.0'] });
  assert.equal(room.saved.kept.length, 1);
  assert.equal(room.saved.kept[0].value, '{5}');
  // the room and both copies start again: the kept value is still there to put back, from the room's storage
  room.restart();
  for (const m of members) m.restart();
  await ready(room, members, 4);
  assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true, ids: ['4.0'] });
  assert.deepEqual(
    a.sync.status().kept?.map((k) => [k.by, k.replacedBy]),
    [['A', 'B']],
  );
  // a third device puts it back by id: B's 7 is replaced in turn, said and kept
  const c = member(t, room, 'C', false, { device: true });
  const all = [...members, c];
  await ready(room, all, 4);
  const id = c.sync.status().kept![0].id;
  assert.deepEqual(restoreInto(c.dir, c.sync, id).files, [file]);
  await ready(room, all, 5);
  assert.equal(roomX(room), '{5}');
  assert.deepEqual(
    room.saved.kept.map((k) => [k.value, k.by?.id, k.replacedBy?.id]),
    [['{7}', 'B', 'C']],
  );
  assert.deepEqual(room.applied.at(-1)!.settled, [id]);
  for (const m of all) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
});

// A records ranges 1 and 3; B records range 2 and a stretch overlapping range 3: they clash only there.
const clash = stroke(1500, 1800, 0.3);
const withClash = (s: string) => applyTake(applyTake(s, ranges[1], mapping, 30), clash, mapping, 30);

for (const mode of ['heard', 'flight', 'ack'] as Mode[])
  test(`clashing offline batches (${mode}): the later replaces the whole value, the room keeps the earlier, and putting it back brings back only the clashing stretch over the other`, async (t) => {
    const { room, a, b } = await start(t);
    const members = [a, b];
    for (const m of members) m.sync.stop();
    for (const i of [0, 2]) await take(a, i);
    await take(b, 1);
    await b.run('apply_take', { path: file, take: clash, targets: [mapping] });
    await land(room, a, b, mode, 2);
    assert.equal(roomX(room), withClash(base));
    // both are told, whether or not B heard A first
    assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true, ids: ['4.0'] });
    assert.deepEqual(b.sync.status().over, { n: 1, by: ['A'], mine: false, ids: ['4.0'] });
    assert.equal(room.saved.kept.length, 1);
    // a restart of everything keeps it
    room.restart();
    for (const m of members) m.restart();
    await ready(room, members, 4);
    assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true, ids: ['4.0'] });
    restoreInto(a.dir, a.sync);
    await ready(room, members, 5);
    // A's ranges back, B's range 2 kept; only the clash went A's way, and B's clashing stretch is kept in turn
    assert.equal(plays(roomX(room)), 'r0+1+2');
    assert.deepEqual(
      room.saved.kept.map((k) => [k.by?.id, k.replacedBy?.id]),
      [['B', 'A']],
    );
    // A chose to: it is not told again; B is, and B's stretch is kept to put back in turn
    assert.equal(a.sync.status().over, undefined);
    assert.deepEqual(b.sync.status().over, { n: 1, by: ['A'], mine: true, ids: ['5.0'] });
    // and B can put its stretch back the same way
    restoreInto(b.dir, b.sync);
    await ready(room, members, 6);
    assert.equal(plays(roomX(room)), 'other');
    assert.equal(curveAt(roomX(room), 1.65), curveAt(withClash(base), 1.65));
    assert.equal(curveAt(roomX(room), 0.35), curveAt(record(base, [0]), 0.35));
    for (const m of members) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
  });

test('which offline batches the room merges: every batch is a list of stretches', () => {
  const both = (x: number[], y: number[]) => {
    const out: string[] = [];
    for (const [first, second] of [
      [x, y],
      [y, x],
    ]) {
      const files = { [file]: attr(base) };
      applyAll(files, change(base, record(base, first)));
      applyAll(files, change(base, record(base, second)));
      out.push(plays(files[file].attrs.x));
    }
    return out;
  };
  assert.deepEqual(both([0, 3], [1, 2]), ['r0+1+2+3', 'r0+1+2+3']);
  assert.deepEqual(both([0, 1], [2, 3]), ['r0+1+2+3', 'r0+1+2+3']);
  assert.deepEqual(both([0], [1, 3]), ['r0+1+3', 'r0+1+3']);
  assert.deepEqual(both([0, 2], [1, 3]), ['r0+1+2+3', 'r0+1+2+3']);
  assert.deepEqual(both([0, 2], [1]), ['r0+1+2', 'r0+1+2']);
  // and the sender has nothing to report
  assert.equal(overlap(change(base, record(base, [1, 3])), change(base, record(base, [0, 2])), undefined).length, 0);
});
test('interleaved edge cases fall back to whole-value order with an overwrite to report', () => {
  const t = (s: string, rs: [number, number, number][]) =>
    record(
      s,
      rs.map((_, i) => i),
      rs.map(([a, b, v]) => stroke(a, b, v)),
    );
  const K = (v: number[], ease = '') => '{[' + v.map((x, i) => `{at: ${i / 2}, value: ${x}${ease}}`).join(', ') + ']}';
  const smooth = ', ease: "smooth"';
  const cases: [string, string, string, string, { keys: boolean }?][] = [
    [
      'touching ranges',
      base,
      t(base, [
        [200, 500, 1],
        [1100, 1400, 0.6],
      ]),
      t(base, [
        [500, 800, 0.8],
        [1400, 1700, 0.4],
      ]),
    ],
    // an ordinary key edit changes the interpolation up to its neighbours
    ['interpolated keys', K([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), K([0, 9, 2, 3, 4, 99, 6, 7, 8, 9]), K([0, 1, 2, 88, 4, 5, 6, 77, 8, 9])],
    ['an expression', '{t => t * 10}', '{t => t * 11}', '{t => t * 12}'],
    ['eased keys', K([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], smooth), K([0, 9, 2, 3, 4, 5, 6, 7, 8, 9], smooth), K([0, 1, 2, 3, 4, 5, 6, 77, 8, 9], smooth)],
    // from the review of #3118: 30f is a second in, so these meet; compared as 30 and 1.2 they seemed apart
    [
      'frames beside seconds, meeting',
      '{0}',
      '{[{at: 0, value: 0}, {at: "30f", value: 0}, {at: "45f", value: 9}, {at: "60f", value: 0}]}',
      '{[{at: 0, value: 0}, {at: 1.2, value: 0}, {at: 1.5, value: 5}, {at: 1.8, value: 0}]}',
    ],
    [
      'frames beside seconds, apart',
      '{0}',
      '{[{at: 0, value: 0}, {at: "30f", value: 0}, {at: "45f", value: 9}, {at: "60f", value: 0}]}',
      '{[{at: 0, value: 0}, {at: 4, value: 0}, {at: 5, value: 5}, {at: 6, value: 0}]}',
    ],
    [
      'an end rewritten in frames',
      '{[{at: 0, value: 0}, {at: 8, value: 9}]}',
      '{[{at: 0, value: 0}, {at: "240f", value: 5}]}',
      '{[{at: 0, value: 3}, {at: 8, value: 9}]}',
    ],
    ['an old client (no range hint)', base, record(base, [0, 2]), record(base, [1, 3]), { keys: false }],
  ];
  for (const [name, src, x, y, o] of cases)
    for (const [first, second] of [
      [x, y],
      [y, x],
    ]) {
      const files = { [file]: attr(src) };
      applyAll(files, change(src, first, o));
      applyAll(files, change(src, second, o));
      assert.equal(files[file].attrs.x, second, name);
      assert.equal(overlap(change(src, second, o), change(src, first, o), undefined).length, 1, name);
      assert.ok(!independentCurves(change(src, first, o)[0], change(src, second, o)[0]), name);
    }
});

/** Keys on a grid of half seconds ([step, value]), written in frames or in seconds. */
const keyList = (keys: number[][], frames: boolean) => `{[${keys.map(([i, v]) => `{at: ${frames ? `"${i * 15}f"` : i / 2}, value: ${v}}`).join(', ')}]}`;

schedules(
  'keys written on two devices, each in frames or in seconds: both kept in one unit and apart, else the later whole and the earlier kept',
  async (_seed, random, t) => {
    random(); // the first number is nearly the same for every small seed
    const pick = (n: number) => Math.floor(random() * n);
    const { room, a, b } = await start(t);
    const members = [a, b];
    const set = (m: Member, value: string) => m.run('set_tsx_attrs', { path: file, sets: [{ element: 'bar', attr: 'x', value }] });
    const units = random() < 0.4 ? Array(3).fill(random() < 0.5) : [0, 1, 2].map(() => random() < 0.5);
    const height = (m: number) => 1000 * (m + 1) + pick(900);
    let was: string, lists: number[][][], both: number[][], apart: boolean;
    if (random() < 0.5) {
      // a list both change keys of: a key's new value changes the move up to the keys beside it
      const keys = Array.from({ length: 13 }, (_, i) => [i, i * 10]);
      const edits = [0, 1].map((m) => new Map(Array.from({ length: 1 + pick(2) }, () => [pick(13), height(m)])));
      was = keyList(keys, units[0]);
      lists = edits.map((e) => keys.map(([i, v]) => [i, e.get(i) ?? v]));
      both = keys.map(([i, v]) => [i, edits[0].get(i) ?? edits[1].get(i) ?? v]);
      apart = [...edits[0].keys()].every((x) => [...edits[1].keys()].every((y) => Math.abs(x - y) > 2));
    } else {
      // a still value both animate: each its own bump, back to the value at both ends. A plain number has no unit
      const bumps = [0, 1].map((m) => [[1 + pick(12), height(m)]].flatMap(([i, v]) => [[i, 0], [i + 1, v], [i + 2, 0]])); // prettier-ignore
      was = '{0}';
      units[0] = units[1];
      lists = bumps.map((k) => [[0, 0], ...k]);
      both = [[0, 0], ...bumps.toSorted((x, y) => x[0][0] - y[0][0]).flat()];
      apart = Math.abs(bumps[0][0][0] - bumps[1][0][0]) > 2;
    }
    await set(a, was);
    await ready(room, members, 3);
    const wrote = lists.map((k, i) => keyList(k, units[i + 1]));
    for (const m of members) m.hold(true);
    for (const [i, m] of members.entries()) await set(m, wrote[i]);
    await until(members, () => members.every((m) => m.up.length === 1));
    const [early, late] = random() < 0.5 ? [0, 1] : [1, 0];
    members[early].up.shift()!();
    await until(members, () => room.saved.rev === 4);
    members[late].up.shift()!();
    await until(members, () => room.saved.rev === 5);
    if (random() < 0.5) members[late].restart();
    for (const m of members) m.hold(false);
    await ready(room, members, 5);
    if (apart && new Set(units).size === 1) {
      assert.deepEqual(stopsOf(roomX(room), 30), stopsOf(keyList(both, units[1]), 30));
      assert.deepEqual(room.saved.kept, []);
    } else {
      assert.equal(roomX(room), wrote[late]);
      assert.deepEqual(
        room.saved.kept.map((k) => k.value),
        [wrote[early]],
      );
    }
    for (const m of members) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
  },
  12,
);

test('interleaved batches keep both contributions in either order', () => {
  for (const [first, second] of [
    [
      [0, 2],
      [1, 3],
    ],
    [
      [1, 3],
      [0, 2],
    ],
  ]) {
    const files = { [file]: attr(base) };
    applyAll(files, change(base, record(base, first)));
    applyAll(files, change(base, record(base, second)));
    assert.equal(plays(files[file].attrs.x), 'r0+1+2+3');
  }
});

test('a Durable Object keeps replaced values beside the change, finds them on waking and lets old ones go', async () => {
  const data = new Map<string, unknown>();
  const sealed = {
    get: async <T>(k: string) => data.get(k) as T | undefined,
    list: async <T>(o: { prefix: string }) => new Map([...data].filter(([k]) => k.startsWith(o.prefix)).sort() as [string, T][]),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => data.set(k, structuredClone(v))),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
  };
  const store = durableStore(sealed, async () => []);
  const at = Date.now();
  const kept = (id: string, when = at): Kept => ({ id, file, path: ['x'], value: '{5}', rev: 1, at: when });
  await store.save(1, 'o', {}, undefined, undefined, { put: [kept('1.0'), kept('1.1', at - KEPT_FOR - 1)], drop: [] });
  assert.deepEqual(
    (await store.load()).kept?.map((k) => k.id),
    ['1.0'],
  );
  // the old one was let go from the storage too
  assert.deepEqual(
    [...data.keys()].filter((k) => k.startsWith('k:')),
    ['k:1.0'],
  );
  await store.save(2, 'o', {}, undefined, undefined, { put: [], drop: ['1.0'] });
  assert.deepEqual((await store.load()).kept, []);
});

// Review of #2044: what the room judges replaced, what it keeps and what a restore puts back.
const A = { id: 'a', name: 'A-Mac' };
const B = { id: 'b', name: 'BEAR-PC' };
const json = 'compositions/main.json';
/** The room's judgement of A's change cs (made on revision 10, the room at 11 after B's log entry). */
const judge = (files: Record<string, unknown>, before: Record<string, unknown>, cs: { c: Change; prior: unknown }[], theirs: Change[], sent: never[] = []) =>
  replaced(
    'copyA',
    sent,
    A,
    files,
    cs,
    before,
    async () => [{ t: 'applied', rev: 11, by: 'copyB', seq: 1, changes: theirs, from: { device: B, commits: [] } } as Applied],
    10,
    11,
    [],
  );

test("restoring with no id puts back only what the notice said, one way: never the device's own later edits", () => {
  // B's x was replaced by A, then A's y by B: on B, the notice says one value of B's, and putting it back brings x only
  const o = new Overs();
  o.joined(
    [
      { id: '5.0', file: json, path: ['x'], value: 'B-x', rev: 5, at: Date.now(), by: B, replacedBy: A },
      { id: '7.0', file: json, path: ['y'], value: 'A-y', rev: 7, at: Date.now(), by: A, replacedBy: B },
    ],
    7,
  );
  assert.deepEqual(o.status(B), { n: 1, by: ['A-Mac'], mine: true, ids: ['5.0'] });
  assert.deepEqual(
    o.pick(undefined, B).map((k) => k.id),
    ['5.0'],
  );
  assert.deepEqual(
    o.pick(undefined, A).map((k) => k.id),
    ['7.0'],
  );
  // told here that B's own change replaced A's y: the notice says that one, and that is what goes back
  const told = new Overs();
  told.joined([], 7);
  const before = { [json]: { x: 'B-x', y: 'A-y' } };
  told.answered([{ file: json, path: ['y'], device: A }], before);
  told.applied(
    {
      t: 'applied',
      rev: 8,
      by: 'copyB',
      seq: 1,
      changes: [{ file: json, path: ['y'], value: 'B-y' }],
      kept: [
        { id: '8.0', file: json, path: ['y'], value: 'A-y', rev: 8, at: Date.now(), by: A, replacedBy: B },
        { id: '8.1', file: json, path: ['z'], value: 'B-z', rev: 8, at: Date.now(), by: B, replacedBy: A },
      ],
    },
    B,
  );
  assert.deepEqual(told.status(B), { n: 1, by: ['A-Mac'], mine: false, ids: ['8.0'] });
  assert.deepEqual(
    told.pick(undefined, B).map((k) => k.id),
    ['8.0'],
  );
});

test('a reorder of the list that holds a value is not a write over it: no false over or kept', async () => {
  const files = { [json]: { layers: { '#E': { x: 2 }, '#F': { x: 0 } } } };
  const before = { [json]: { layers: { '#E': { x: 1 }, '#F': { x: 0 } } } };
  const mine = [{ c: { file: json, path: ['layers', '#E', 'x'], value: 2 }, prior: 1 }];
  assert.deepEqual(await judge(files, before, mine, [{ file: json, path: ['layers'], order: ['F', 'E'] }]), { over: [], kept: [] });
  // the same place, inside it, or the whole of what holds it are
  for (const theirs of [
    { file: json, path: ['layers', '#E', 'x'], value: 1 },
    { file: json, path: ['layers', '#E'], value: { x: 1 } },
    { file: json, path: ['layers'], value: { '#E': { x: 1 }, '#F': { x: 0 } } },
  ] as Change[]) {
    const r = await judge(files, before, mine, [theirs]);
    assert.deepEqual(
      r.kept.map((k) => [k.value, k.by?.id]),
      [[1, 'b']],
      JSON.stringify(theirs.path),
    );
  }
});

test('media and text files are never judged or kept, and a kept value is never written over one', async () => {
  const bytes = (h: string) => ({ $bytes: { sha256: h, size: 3, chunks: [h] } });
  const clip = 'media/clip.mp4';
  const brief = 'documents/brief.md';
  for (const [f, was, now] of [
    [clip, bytes('one'), bytes('two')],
    [brief, 'the brief', 'my brief'],
  ] as const) {
    const r = await judge({ [f]: now }, { [f]: was }, [{ c: { file: f, path: [], value: now }, prior: was }], [{ file: f, path: [], value: was }]);
    assert.deepEqual(r, { over: [], kept: [] }, f);
  }
  // one kept by a room before this rule is skipped where it would go into media or text
  const files: Record<string, unknown> = { [clip]: 'binary as text', [brief]: 'my brief' };
  const put = putBackKept(files, [
    { id: '1.0', file: clip, path: [], value: bytes('one'), rev: 1, at: Date.now() },
    { id: '1.1', file: brief, path: [], value: { not: 'text' }, rev: 1, at: Date.now() },
  ]);
  assert.deepEqual(put.files, []);
  assert.deepEqual(files, { [clip]: 'binary as text', [brief]: 'my brief' });
});

test('one change keeps at most KEPT_PER_CHANGE values and KEPT_CHANGE_BYTES; the rest are said but not kept', async () => {
  const n = KEPT_PER_CHANGE + 8;
  const big = (i: number) => String(i).padEnd(KEPT_BYTES / 4, '.');
  const before = { [json]: Object.fromEntries(Array.from({ length: n }, (_, i) => [`v${i}`, big(i)])) };
  const files = { [json]: Object.fromEntries(Array.from({ length: n }, (_, i) => [`v${i}`, 'mine'])) };
  const mine = Array.from({ length: n }, (_, i) => ({ c: { file: json, path: [`v${i}`], value: 'mine' }, prior: big(i) }));
  const theirs = Array.from({ length: n }, (_, i) => ({ file: json, path: [`v${i}`], value: big(i) }));
  const r = await judge(files, before, mine, theirs);
  assert.equal(r.over.length, n, 'every value replaced is said');
  assert.ok(r.kept.length < n && r.kept.length <= KEPT_PER_CHANGE);
  assert.ok(JSON.stringify(r.kept).length <= KEPT_CHANGE_BYTES + r.kept.length);
  // and in all, the room keeps the newest within KEPT_TOTAL_BYTES (a join says them)
  const many: Kept[] = Array.from({ length: 40 }, (_, i) => ({ id: `${i}.0`, file: json, path: ['v'], value: big(i), rev: i, at: Date.now() }));
  const left = fresh(many);
  assert.ok(JSON.stringify(left).length <= KEPT_TOTAL_BYTES + left.length);
  assert.equal(left.at(-1)!.id, '39.0');
});

test('a value said with the change is kept as it was just before the change at that place, not read from the files before', async () => {
  // the room's value just before each change it applied (priors) is the one kept; the files before are a fallback
  const files = { [json]: { x: 'mine' } };
  const r = await replaced(
    'copyA',
    [{ file: json, path: ['x'], device: B }] as never,
    A,
    files,
    [{ c: { file: json, path: ['x'], value: 'mine' }, prior: 'theirs' }],
    {},
    async () => [],
    undefined,
    11,
    [],
  );
  assert.deepEqual(
    r.kept.map((k) => k.value),
    ['theirs'],
  );
});

test('a value too large to keep is still told, and putting back brings it from the copy that was told beside the kept one', async (t) => {
  const { room, a, b } = await start(t);
  const members = [a, b];
  const large = `{"${'a'.repeat(KEPT_BYTES)}"}`;
  for (const m of members) m.hold(true);
  await a.run('set_tsx_attrs', {
    path: file,
    sets: [
      { element: 'bar', attr: 'x', value: large },
      { element: 'bar', attr: 'y', value: '{1}' },
    ],
  });
  await b.run('set_tsx_attrs', {
    path: file,
    sets: [
      { element: 'bar', attr: 'x', value: '{7}' },
      { element: 'bar', attr: 'y', value: '{2}' },
    ],
  });
  await until(members, () => members.every((m) => m.up.length === 1));
  a.up.shift()!();
  await until(members, () => room.saved.rev === 3);
  b.up.shift()!();
  await until(members, () => room.saved.rev === 4);
  for (const m of members) m.hold(false);
  await ready(room, members, 4);
  assert.equal(room.applied.at(-1)!.over?.length, 2, 'both said');
  assert.deepEqual(
    room.saved.kept.map((k) => k.value),
    ['{1}'],
    'the large one not kept',
  );
  assert.deepEqual(a.sync.status().over, { n: 2, by: ['B'], mine: true, ids: ['4.1'] });
  assert.deepEqual(restoreInto(a.dir, a.sync).files, [file]);
  await ready(room, members, 5);
  const bar = parseTsx(formatFile(file, room.saved.files[file])).root[0].children[0].children[0].attrs;
  assert.deepEqual([bar.x, bar.y], [large, '{1}']);
});

// Re-review of #2044: a change the room moves with an element (relocate), a whole file deleted, and the count told.
const boxes = `export default (
  <Composition id="main" width={1280} height={720} fps={30} duration={3}>
    <Group id="left">
      <Rect id="box" w={60} h={100} x={0} />
    </Group>
    <Group id="right">
      <Rect id="anchor" w={10} h={20} x={15} />
    </Group>
  </Composition>
);`;

async function boxStage(t: TestContext) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const a = member(t, room, 'A', true, { device: true });
  await ready(room, [a], 1);
  await a.run('put_composition', { name: 'main', tsx: boxes });
  await ready(room, [a], 2);
  const b = member(t, room, 'B', false, { device: true });
  await ready(room, [a, b], 2);
  return { room, a, b, both: [a, b] };
}
const boxX = (room: Room, group: string) =>
  parseTsx(formatFile(file, room.saved.files[file]))
    .root[0]!.children.find((g) => g.id === group)
    ?.children.find((e) => e.id === 'box')?.attrs.x;
const setX = (m: Member, value: number) => m.run('set_tsx_attr', { path: file, element: 'box', attr: 'x', value: `{${value}}` });
const moveBox = (m: Member) => m.run('edit_tsx', { path: file, edit: { edit: 'move', element: 'box', to: 'right' } });

/** held: B's change is on its way before A's set and move; away: B edits offline and hears both on its way back. */
for (const how of ['held', 'away'] as const)
  test(`a value one copy set and then moved, set again by a copy that saw neither (${how}): the room says and keeps it at the new place`, async (t) => {
    const { room, a, b, both } = await boxStage(t);
    if (how === 'held') b.hold(true);
    else b.sync.stop();
    await setX(b, 7);
    if (how === 'held') await until(both, () => b.up.length === 1);
    await setX(a, 5);
    await ready(room, [a], 3);
    await moveBox(a);
    await ready(room, [a], 4);
    if (how === 'held') b.hold(false);
    else b.restart();
    await ready(room, both, 5);
    assert.equal(boxX(room, 'right'), '{7}');
    const over = room.applied.at(-1)!.over ?? [];
    assert.deepEqual(
      over.map((o) => [o.path.includes('#right'), o.path.at(-1), o.device?.id]),
      [[true, 'x', 'A']],
    );
    assert.deepEqual(
      room.saved.kept.map((k) => [k.value, k.by?.id, k.path.includes('#right')]),
      [['{5}', 'A', true]],
    );
    assert.equal(a.sync.status().over?.n, 1);
    assert.equal(b.sync.status().over?.n, 1);
    assert.deepEqual(restoreInto(a.dir, a.sync).files, [file]);
    await ready(room, both, 6);
    assert.equal(boxX(room, 'right'), '{5}');
  });

test('a move of the element that holds a value is not a write over it: a change made after seeing the value is not told', async (t) => {
  const { room, a, b, both } = await boxStage(t);
  await setX(a, 5);
  await ready(room, both, 3);
  b.hold(true);
  await setX(b, 7);
  await until(both, () => b.up.length === 1);
  await moveBox(a);
  await ready(room, [a], 4);
  b.hold(false);
  await ready(room, both, 5);
  assert.equal(boxX(room, 'right'), '{7}');
  assert.equal(room.applied.at(-1)!.over, undefined);
  assert.deepEqual(room.saved.kept, []);
  for (const m of both) assert.equal(m.sync.status().over, undefined);
});

test('a value said with a change the room moves with its element is kept from the new place, and both copies can put it back', async (t) => {
  // B heard A's x (rev 3) on top of its own offline edit, so it says it sets over it; A moved the element before B's
  // change landed, and the room moves B's change after it
  const { room, a, b, both } = await boxStage(t);
  b.sync.stop();
  await setX(b, 7);
  await setX(a, 5);
  await ready(room, [a], 3);
  b.hold(true);
  b.restart();
  await until(both, () => b.up.length === 1 && b.sync.status().rev === 3);
  await moveBox(a);
  await ready(room, [a], 4);
  b.hold(false);
  await ready(room, both, 5);
  assert.equal(boxX(room, 'right'), '{7}');
  const over = room.applied.at(-1)!.over ?? [];
  assert.deepEqual(
    over.map((o) => [o.path.includes('#right'), o.device?.id]),
    [[true, 'A']],
  );
  assert.deepEqual(
    room.saved.kept.map((k) => [k.value, k.by?.id]),
    [['{5}', 'A']],
  );
  // B (it replaced A's) is told one value, and its memory names the new place
  assert.equal(b.sync.status().over?.n, 1);
  assert.deepEqual(
    b.sync.overBack(new Set()).map((c) => [c.path.includes('#right'), 'value' in c ? c.value : 'del']),
    [[true, '{5}']],
  );
  assert.equal(a.sync.status().over?.n, 1);
  assert.deepEqual(restoreInto(a.dir, a.sync).files, [file]);
  await ready(room, both, 6);
  assert.equal(boxX(room, 'right'), '{5}');
});

test('a file deleted by a copy that had not seen another copy edit it: the room says so and keeps the file to put back', async (t) => {
  const { room, a, b, both } = await boxStage(t);
  b.hold(true);
  fs.rmSync(path.join(b.dir, file));
  b.sync.noteWrite(path.join(b.dir, file));
  await until(both, () => b.up.length === 1);
  await setX(a, 5);
  await ready(room, [a], 3);
  b.hold(false);
  await ready(room, both, 4);
  assert.equal(room.saved.files[file], undefined);
  assert.deepEqual(
    (room.applied.at(-1)!.over ?? []).map((o) => [o.file, o.path, o.device?.id]),
    [[file, [], 'A']],
  );
  assert.deepEqual(
    room.saved.kept.map((k) => [k.file, k.path, k.by?.id]),
    [[file, [], 'A']],
  );
  assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true, ids: [room.saved.kept[0]!.id] });
  assert.deepEqual(restoreInto(a.dir, a.sync).files, [file]);
  await ready(room, both, 5);
  assert.equal(boxX(room, 'left'), '{5}');
});

test('told twice of the same place in one session: the count is the places it puts back', () => {
  const o = new Overs();
  o.joined([], 1);
  const before = { [json]: { x: 'A-x', y: 'A-y' } };
  o.answered([{ file: json, path: ['x'], device: A }], before);
  o.answered([{ file: json, path: ['x'], device: A }], before);
  o.answered([{ file: json, path: ['y'], device: A }], before);
  assert.equal(o.status(B)?.n, 2);
  assert.equal(o.restore().length, 2);
});
