// #2044. Two copies record interleaved stretches of one property while away from the room: A records
// ranges 1 and 3, B records ranges 2 and 4, both from the same revision. Each copy sends everything it
// recorded as one change. These tests pin what happens today; the lines marked "#2044 gap" are the
// behaviour the issue asks to change (formal/keys/Interleaved.tla, InterleavedCode and InterleavedTold).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { applyTake, type PerformanceInput } from '../core/performance-keys.ts';
import { stopsOf, valueAt } from '../core/tsx-values.ts';
import { applyAll, diff, formatFile } from '../core/sync-patch.ts';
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
 * ack: as flight, and the earlier copy's acknowledgement is lost (it restarts while its change is unsure). */
type Mode = 'heard' | 'flight' | 'ack';

for (const mode of ['heard', 'flight', 'ack'] as Mode[])
  for (const aFirst of [true, false]) {
    test(`interleaved offline batches (${mode}, ${aFirst ? 'A' : 'B'} lands first): the later batch replaces the earlier`, async (t) => {
      const { room, a, b } = await start(t);
      const members = [a, b];
      const [early, late] = aFirst ? [a, b] : [b, a];
      await away(a, b);
      if (mode === 'heard') {
        early.restart();
        await ready(room, [early], 3);
        late.restart();
        await ready(room, members, 4);
      } else {
        for (const m of members) {
          m.hold(true);
          m.restart();
        }
        await until(members, () => members.every((m) => m.up.length === 1));
        early.up.shift()!();
        await until(members, () => room.saved.rev === 3);
        late.up.shift()!();
        await until(members, () => room.saved.rev === 4);
        if (mode === 'ack') early.restart();
        for (const m of members) m.hold(false);
        await ready(room, members, 4);
      }
      // one change per copy: an offline batch is a single whole-value change of x
      assert.equal(room.applied.length, 4);
      const later = late === a ? 'r0+2' : 'r1+3';
      // #2044 gap: should be r0+1+2+3 (both contributions)
      assert.equal(plays(roomX(room)), later);
      for (const m of members) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
      // #2044 gap: in flight (and with the lost acknowledgement) nobody is told and nothing is kept to put back
      const told = mode === 'heard';
      assert.deepEqual(early.sync.status().over ?? null, told ? { n: 1, by: [late.name], mine: true } : null);
      assert.deepEqual(late.sync.status().over ?? null, told ? { n: 1, by: [early.name], mine: false } : null);
      const cold = member(t, room, 'C');
      const all = [...members, cold];
      await ready(room, all, 4);
      const winner = record(base, late === a ? [0, 2] : [1, 3]);
      // inside each range and one frame either side of each edge (compile snaps to frames; at an edge frame
      // itself the engine and valueAt order two stops at one time differently, so plays() covers the edges)
      for (const frame of [5, 7, 10, 14, 16, 23, 25, 28, 32, 34, 41, 43, 46, 50, 52, 59, 61, 64, 68, 70]) {
        const time = frame / 30;
        const props = await tsxProps(cold.dir, file, 'bar', time);
        assert.ok(Array.isArray(props));
        const got = props.find((p) => p.name === 'x')?.value as number;
        assert.ok(Math.abs(got - valueAt(stopsOf(winner)!, time)) < 1e-9, `frame ${frame}: ${got}`);
      }
      // #2044 gap: the overwritten author cannot undo (the peer's overlapping write blocks its commits)
      await assert.rejects(early.run('undo'), /nothing to undo/);
      // the author whose batch won reverses only its own last recording
      await late.run('undo');
      await ready(room, all, 5);
      assert.equal(plays(roomX(room)), late === a ? 'r0' : 'r1');
    });
  }

test('control: two plain values set at the same moment in flight are not reported either', async (t) => {
  const { room, a, b } = await start(t);
  const members = [a, b];
  for (const m of members) m.hold(true);
  await a.run('set_tsx_attrs', {
    path: file,
    sets: [{ element: 'bar', attr: 'x', value: '{5}' }],
  });
  await b.run('set_tsx_attrs', {
    path: file,
    sets: [{ element: 'bar', attr: 'x', value: '{7}' }],
  });
  await until(members, () => members.every((m) => m.up.length === 1));
  a.up.shift()!();
  await until(members, () => room.saved.rev === 3);
  b.up.shift()!();
  await until(members, () => room.saved.rev === 4);
  for (const m of members) m.hold(false);
  await ready(room, members, 4);
  assert.equal(roomX(room), '{7}');
  // sync.md#offline says copies changing one value in the same moment are told; with both in flight they are not
  for (const m of members) assert.equal(m.sync.status().over, undefined);
});

test('a heard overwrite can be put back only whole, and the offer is gone after a restart', async (t) => {
  for (const restartFirst of [false, true]) {
    const { room, a, b } = await start(t);
    const members = [a, b];
    await away(a, b);
    a.restart();
    await ready(room, [a], 3);
    b.restart();
    await ready(room, members, 4);
    if (restartFirst) {
      a.restart();
      await ready(room, members, 4);
    }
    // ops/live-sync.ts restoreOverwritten, on this copy's LiveSync
    const back = a.sync.overBack();
    if (restartFirst) {
      // #2044 gap: Overs lives in memory only
      assert.deepEqual(back, []);
      assert.equal(a.sync.status().over, undefined);
      assert.equal(plays(roomX(room)), 'r1+3');
      continue;
    }
    assert.equal(back.length, 1);
    const target = path.join(a.dir, file);
    const files: Record<string, unknown> = {
      [file]: parseTsx(fs.readFileSync(target, 'utf8')),
    };
    applyAll(files, back);
    fs.writeFileSync(target, formatFile(file, files[file]));
    a.sync.noteWrite(target);
    await ready(room, members, 5);
    // #2044 gap: putting A's version back drops B's ranges; no version holds both
    assert.equal(plays(roomX(room)), 'r0+2');
  }
});

test('which offline batches the room merges: only one window per batch', () => {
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
  // nested or one-sided batches fit in an unchanged interval of the other
  assert.deepEqual(both([0, 3], [1, 2]), ['r0+1+2+3', 'r0+1+2+3']);
  assert.deepEqual(both([0, 1], [2, 3]), ['r0+1+2+3', 'r0+1+2+3']);
  assert.deepEqual(both([0], [1, 3]), ['r0+1+3', 'r0+1+3']);
  // #2044 gap: interleaved batches fall back to whole-value order, and the later sender reports it only if it heard first
  assert.deepEqual(both([0, 2], [1, 3]), ['r1+3', 'r0+2']);
  assert.equal(overlap(change(base, record(base, [1, 3])), change(base, record(base, [0, 2])), undefined).length, 1);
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

test('#2044: interleaved batches keep both contributions in either order', { todo: '#2044 not fixed yet' }, () => {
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
