// #1621. Two people record the same property from the same revision.
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopsOf } from '../core/tsx-values.ts';
import { applyTake, recordingSource, type PerformanceInput } from '../core/performance-keys.ts';
import { applyAll, diff, formatFile } from '../core/sync-patch.ts';
import { overlap } from '../ops/live-over.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { schedules } from './collaboration-seeds.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { member, ready, until, file } from './collaboration-member.ts';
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
const first = stroke(250, 750, 1);
const last = stroke(1500, 2000, 0.75);
const base = '{[{at: 0, value: 0}, {at: 3, value: 90}]}';
const left = applyTake(base, first, mapping, 30);
const right = applyTake(base, last, mapping, 30);
const both = applyTake(left, last, mapping, 30);

schedules('disjoint apply_take recordings and local reversals preserve both cuts', async (seed, random, t) => {
  const room = memoryRoom('owner', undefined, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  const target = path.join(a.dir, file);
  const src = fs
    .readFileSync(target, 'utf8')
    .replace('x={0}', 'x=' + base)
    .replace('</Layer>', `<Draw id="draw" in={[ref('bar')]} /><Output id="out" in={ref('draw')} /></Layer>`);
  fs.writeFileSync(target, src);
  a.sync.noteWrite(target);
  await ready(room, [a], 2);
  const b = member(t, room, 'B');
  const members = [a, b];
  await ready(room, members, 2);
  const read = () => parseTsx(formatFile(file, room.saved.files[file])).root[0].children[0].children[0].attrs.x;
  for (const m of members) {
    m.hold(true);
    await m.run('apply_take', { path: file, take: m === a ? first : last, targets: [mapping] });
  }
  await until(members, () => members.every((m) => m.up.length === 1));
  const order = Math.floor(random() * 65536) % 2 ? members : members.toReversed();
  const [early, late] = order;
  early.up.shift()!();
  await until(members, () => members.every((m) => m.down.length === 1));
  if (random() < 0.5) {
    late.down.shift()!();
    await ready(room, [late], 3);
  }
  late.up.shift()!();
  await until(members, () => early.down.length === 2);
  if (seed % 2) late.restart();
  else late.replay();
  for (const m of members) m.hold(false);
  await ready(room, members, 4);
  const cold = member(t, room, 'C');
  members.push(cold);
  await ready(room, members, 4);
  const check = (expected: string) => {
    assert.equal(read(), expected);
    for (const m of members) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), formatFile(file, room.saved.files[file]));
    assert.ok(room.applied.at(-1)!.changes.every((c) => !('curve' in c)));
  };
  check(both);
  for (const [time, x] of [
    [0.25, 200],
    [0.75, 22.5],
    [1.5, 150],
    [2, 60],
  ]) {
    const props = await tsxProps(cold.dir, file, 'bar', time);
    assert.ok(Array.isArray(props));
    assert.equal(props.find((p) => p.name === 'x')?.value, x);
  }
  await a.run('undo');
  await ready(room, members, 5);
  check(right);
  await a.run('redo');
  await ready(room, members, 6);
  check(both);
  await b.run('undo');
  await ready(room, members, 7);
  check(left);
});

/** A JSON element's motion of one prop, as a release before TSX wrote it: a segment from each stop to the next. */
const segmentsOf = (prop: string, stops: { t: number; v: number }[]) =>
  stops.slice(1).map((s, i) => ({ prop, from: stops[i]!.v, to: s.v, at: stops[i]!.t, dur: s.t - stops[i]!.t, ease: 'linear' }));

test('a JSON element’s motion on different stretches of one property survives both arrival orders', () => {
  const path = 'compositions/main.json';
  const track = (x: number, y: number) => ({
    anim: segmentsOf(
      'x',
      [0, x, 2, 3, y, 5].map((v, t) => ({ t, v })),
    ),
  });
  const initial = track(1, 4);
  const edits = [diff(path, initial, track(20, 4)), diff(path, initial, track(1, 30))];
  for (const order of [edits, edits.toReversed()]) {
    const files = { [path]: structuredClone(initial) };
    for (const changes of order) applyAll(files, changes);
    assert.deepEqual(files[path], track(20, 30));
  }
});

const attr = (x: string) => ({ attrs: { x } });
const change = (from: string, to: string) => diff(file, attr(from), attr(to));

test('a successful merge does not offer to restore the whole attribute, but overlapping recordings still do', () => {
  const mine = change(base, left);
  const peer = change(base, right);
  assert.deepEqual(overlap(mine, peer, undefined), []);
  for (const take of [stroke(250, 750, 0.5), stroke(500, 1000, 0.5)]) {
    const other = applyTake(base, take, mapping, 30);
    // the curve both edited goes with it, so the room keeps it beside the value it replaces (#2044)
    assert.deepEqual(overlap(mine, change(base, other), undefined), [{ file, path: ['attrs', 'x'], base }]);
    const files = { [file]: attr(other) };
    applyAll(files, mine);
    assert.deepEqual(files[file], attr(left));
  }
});

test('unchanged protocol for ordinary values, opaque expressions and older rooms', () => {
  for (const [from, to] of [
    ['{1}', '{2}'],
    ['{t => t}', left],
    ['{[{at:0,value:0},{at:1,value:1,ease:"smooth"}]}', left],
  ]) {
    assert.deepEqual(change(from, to), [{ file, path: ['attrs', 'x'], value: to }]);
  }
  const legacy = diff(file, attr(base), attr(left), [], { keys: false });
  assert.deepEqual(legacy, [{ file, path: ['attrs', 'x'], value: left }]);
  // A pre-range Hub publishes the original message verbatim. Every copy must obey that value.
  const out = { [file]: attr(right) };
  applyAll(out, change(base, left), { published: true });
  assert.deepEqual(out[file], attr(left));
  const newer = { [file]: attr(right) };
  const resolved = applyAll(newer, change(base, left));
  assert.deepEqual(resolved, [{ file, path: ['attrs', 'x'], value: both }]);
  applyAll(out, resolved);
  assert.deepEqual(out, newer);
});

test('a scalar start, a hold and insertion and removal on either side of another take', () => {
  for (const src of ['{42}', '{[{at: 0, value: 1}, {at: 3, value: 2, ease: "hold"}]}']) {
    const a = applyTake(src, first, mapping, 30);
    const b = applyTake(src, last, mapping, 30);
    const expected = applyTake(a, last, mapping, 30);
    for (const [mine, peer] of [
      [a, b],
      [b, a],
    ]) {
      const files = { [file]: attr(peer) };
      applyAll(files, change(src, mine));
      assert.equal(files[file].attrs.x, expected);
      applyAll(files, change(mine, src));
      assert.equal(files[file].attrs.x, peer);
    }
  }
});

test('temporal influence includes interpolated frames outside the changed stop times', () => {
  const keys = (x: number, y: number) => '{[{at:0,value:0},{at:1,value:' + x + '},{at:2,value:' + y + '},{at:3,value:3}]}';
  const files = { [file]: attr(keys(5, 2)) };
  applyAll(files, change(keys(1, 2), keys(1, 7)));
  assert.equal(files[file].attrs.x, keys(1, 7));
});

test('three recordings from one revision, including the middle arriving last, can each be reversed', () => {
  const src = '{[{at: 0, value: 0}, {at: 4, value: 120}]}';
  const takes = [200, 1500, 2750].map((ms, i) => stroke(ms, ms + 500, 0.3 + i * 0.1));
  const values = takes.map((take) => applyTake(src, take, mapping, 30));
  // The uninterrupted parts of the original move are linear. Use the original pins to
  // avoid comparing different floating-point evaluation orders at sub-frame boundaries.
  const pieces = values.map((s) => stopsOf(s, 30)!.slice(1, -1));
  const expected = (ids: number[]) => recordingSource([{ at: 0, value: 0 }, ...ids.flatMap((i) => pieces[i]), { at: 4, value: 120 }]).value;
  const offline = applyTake(values[0], takes[2], mapping, 30);
  const middle = values[1];
  for (const order of [
    [middle, offline],
    [offline, middle],
  ]) {
    const files = { [file]: attr(src) };
    for (const value of order) applyAll(files, change(src, value));
    assert.equal(files[file].attrs.x, expected([0, 1, 2]));
    applyAll(files, change(offline, src));
    assert.equal(files[file].attrs.x, middle);
  }
  for (const order of [
    [0, 2, 1],
    [2, 0, 1],
    [0, 1, 2],
    [1, 0, 2],
    [1, 2, 0],
    [2, 1, 0],
  ]) {
    const files = { [file]: attr(src) };
    for (const i of order) applyAll(files, change(src, values[i]));
    assert.equal(files[file].attrs.x, expected([0, 1, 2]), 'arrival order ' + order);
    for (const i of order) {
      applyAll(files, change(values[i], src));
      assert.equal(files[file].attrs.x, expected([0, 1, 2].filter((j) => j !== i)));
      applyAll(files, change(src, values[i]));
      assert.equal(files[file].attrs.x, expected([0, 1, 2]));
    }
  }
});

test('a range hint cannot address a whole file, an expression, another prop or a replacement element', () => {
  const files = { [file]: attr(base) };
  const patch = { file, path: ['attrs', 'x'], curve: base, value: left };
  assert.deepEqual(
    applyAll(files, [
      { ...patch, path: [] },
      { ...patch, curve: '{t => t}' },
      { ...patch, value: '{t => t}' },
    ]),
    [],
  );
  assert.equal(files[file].attrs.x, base);
  const json = 'compositions/main.json';
  const segments = segmentsOf('x', [
    { t: 0, v: 0 },
    { t: 1, v: 10 },
  ]);
  const doc = { [json]: { anim: segments } };
  assert.deepEqual(applyAll(doc, [{ file: json, path: ['anim', '@y'], curve: segments, value: [{ ...segments[0], to: 100 }] }]), []);
  assert.deepEqual(doc[json].anim, segments);
  const tree = (x: string, born: number) => ({ children: [{ id: 'bar', $born: born, ...attr(x) }] });
  const stale = diff(file, tree(base, 1), tree(left, 1));
  const fresh = { [file]: tree(right, 2) };
  assert.deepEqual(applyAll(fresh, stale), []);
  assert.deepEqual(fresh[file], tree(right, 2));
});

for (const op of ['undo', 'redo'])
  for (const conflict of [false, true]) {
    test(op + ' in flight ' + (conflict ? 'cannot cross a change away and back' : 'keeps a recording on another stretch'), async (t) => {
      const room = memoryRoom('owner', undefined, 'org_team');
      const a = member(t, room, 'A', true);
      await ready(room, [a], 1);
      const b = member(t, room, 'B');
      const members = [a, b];
      await ready(room, members, 1);
      const put = (m: typeof a, value: string) => m.run('set_tsx_attr', { path: file, element: 'bar', attr: 'x', value });
      const mine = applyTake('{0}', first, mapping, 30);
      await put(a, mine);
      await ready(room, members, 2);
      if (op === 'redo') {
        await a.run('undo');
        await ready(room, members, 3);
      }
      const prior = op === 'undo' ? mine : '{0}';
      const reversed = op === 'undo' ? '{0}' : mine;
      let rev = room.saved.rev;
      a.hold(true);
      await a.run(op);
      await until(members, () => a.up.length === 1);
      if (conflict) {
        await put(b, applyTake('{0}', stroke(250, 750, 0.25), mapping, 30));
        await ready(room, [b], ++rev);
      }
      await put(b, applyTake(prior, last, mapping, 30));
      await ready(room, [b], ++rev);
      a.hold(false);
      await ready(room, members, ++rev);
      assert.equal(room.applied.at(-1)!.dropped ?? 0, conflict ? 1 : 0);
      const bytes = formatFile(file, room.saved.files[file]);
      const x = parseTsx(bytes).root[0].children[0].children[0].attrs.x;
      assert.equal(x, applyTake(conflict ? prior : reversed, last, mapping, 30));
      for (const m of members) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), bytes);
    });
  }

test('interleaved offline batches keep both, each batch as its own stretches (#2044)', () => {
  const src = '{0}';
  const batch = (ms: number) => applyTake(applyTake(src, stroke(ms, ms + 500, 1), mapping, 30), stroke(ms + 1800, ms + 2300, 0.5), mapping, 30);
  const a = batch(200),
    b = batch(1100);
  const all = applyTake(applyTake(a, stroke(1100, 1600, 1), mapping, 30), stroke(2900, 3400, 0.5), mapping, 30);
  for (const [mine, peer] of [
    [a, b],
    [b, a],
  ]) {
    const files = { [file]: attr(peer) };
    assert.equal(overlap(change(src, mine), change(src, peer), undefined).length, 0);
    applyAll(files, change(src, mine));
    assert.deepEqual(stopsOf(files[file].attrs.x, 30), stopsOf(all, 30));
  }
});
