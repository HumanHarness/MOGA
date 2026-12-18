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
import { applyAll, diff, formatFile, type Kept } from '../core/sync-patch.ts';
import { durableStore } from '../hub/room-store.ts';
import { KEPT_FOR } from '../hub/room-kept.ts';
import { restoreInto } from '../ops/live-sync.ts';
import { overlap } from '../ops/live-over.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { member, ready, until, file, type Member } from './collaboration-member.ts';
import { memoryRoom } from './live-room.ts';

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
const record = (src: string, ids: number[], from = ranges) => ids.reduce((s, i) => applyTake(s, from[i], mapping), src);

// Every frame at 30 fps, and each range edge a millisecond either side.
const times = [
  ...Array.from({ length: 91 }, (_, f) => f / 30),
  ...ranges.flatMap((r) => [r.from, r.to].flatMap((ms) => [(ms - 1) / 1000, ms / 1000, (ms + 1) / 1000])),
].sort((a, b) => a - b);
const curve = (src: string) => times.map((t) => valueAt(stopsOf(src)!, t));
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

const curveAt = (src: string, t: number) => valueAt(stopsOf(src)!, t);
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
        assert.ok(Math.abs(got - valueAt(stopsOf(both)!, time)) < 1e-9, `frame ${frame}: ${got}`);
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
  assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true });
  assert.deepEqual(b.sync.status().over, { n: 1, by: ['A'], mine: false });
  assert.equal(room.saved.kept.length, 1);
  assert.equal(room.saved.kept[0].value, '{5}');
  // the room and both copies start again: the kept value is still there to put back, from the room's storage
  room.restart();
  for (const m of members) m.restart();
  await ready(room, members, 4);
  assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true });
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
const withClash = (s: string) => applyTake(applyTake(s, ranges[1], mapping), clash, mapping);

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
    assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true });
    assert.deepEqual(b.sync.status().over, { n: 1, by: ['A'], mine: false });
    assert.equal(room.saved.kept.length, 1);
    // a restart of everything keeps it
    room.restart();
    for (const m of members) m.restart();
    await ready(room, members, 4);
    assert.deepEqual(a.sync.status().over, { n: 1, by: ['B'], mine: true });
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
    assert.deepEqual(b.sync.status().over, { n: 1, by: ['A'], mine: true });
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
    }
});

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
