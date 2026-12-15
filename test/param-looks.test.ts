// An element's values on screen (studio/features/param-looks.ts): each value's colour by its name, kept when the list
// changes, a clash moved to the next free label; and the play bar's keyframe row, one diamond per moment, showing all moments or the picked one alone.
import { chipTitles, nearestProperties, readout } from '../studio/features/key-strip.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fnv1a, keyDrag, keyRow, lookAt, momentOnFrame, momentsIn, paramLooks, pressedMoment, rowKey, rowPlan } from '../studio/features/param-looks.ts';

const LABELS = ['blue', 'purple', 'pink', 'red', 'clay', 'amber', 'green', 'teal'] as const;
const home = (n: string) => LABELS[fnv1a(n) % LABELS.length];

test('FNV-1a is the standard 32-bit hash', () => {
  assert.equal(fnv1a(''), 0x811c9dc5);
  assert.equal(fnv1a('a'), 0xe40c292c);
  assert.equal(fnv1a('foobar'), 0xbf9cf968);
});

test("a value's colour comes from its name, whatever else the element lists or in what order", () => {
  const a = paramLooks(['angle', 'size'], LABELS);
  const b = paramLooks(['size', 'angle'], LABELS);
  assert.equal(a.angle, home('angle'));
  assert.equal(b.size, home('size'));
  // a value added after keeps the others' colours
  const c = paramLooks(['angle', 'size', 'tint'], LABELS);
  if (home('angle') !== home('size')) {
    assert.equal(c.angle, a.angle);
    assert.equal(c.size, a.size);
  }
});

test('two values of one element on the same label: the later moves to the next label not taken', () => {
  // find names that clash on their home label
  const names = Array.from({ length: 200 }, (_, i) => `v${i}`);
  const first = names[0]!;
  const clash = names.slice(1).filter((n) => home(n) === home(first));
  assert.ok(clash.length >= 2);
  const got = paramLooks([first, clash[0]!, clash[1]!], LABELS);
  const i = LABELS.indexOf(home(first)!);
  assert.equal(got[first], LABELS[i]);
  assert.equal(got[clash[0]!], LABELS[(i + 1) % 8]);
  assert.equal(got[clash[1]!], LABELS[(i + 2) % 8]);
  // a label taken by a value in between is skipped too
  const next = names.slice(1).find((n) => home(n) === LABELS[(i + 1) % 8])!;
  const skip = paramLooks([first, next, clash[0]!], LABELS);
  assert.equal(skip[clash[0]!], LABELS[(i + 2) % 8]);
  // eight values take all eight labels; a ninth repeats its own
  const eight = names.slice(0, 8);
  assert.equal(new Set(Object.values(paramLooks(eight, LABELS))).size, 8);
  const nine = paramLooks([...eight, 'ninth'], LABELS);
  assert.equal(nine.ninth, home('ninth'));
});

const KEYED = [
  { name: 'angle', ts: [0, 1.5, 3] },
  { name: 'size', ts: [0, 3] },
  { name: 'fade', ts: [0, 1.5, 2] },
];

test('overview retains the same moments and never picks a property during playback', () => {
  const start = keyRow(KEYED, null, 0, 30);
  assert.equal(start.follows, null);
  assert.deepEqual(start.keys[0]!.names, ['angle', 'size', 'fade']);
  for (const t of [0, 0.7, 1.5, 1.95, 2.4, 3]) {
    const row = keyRow(KEYED, null, t, 30);
    assert.deepEqual(
      row.keys.map((k) => k.frame),
      [0, 45, 60, 90],
    );
    assert.equal(row.follows, null);
    assert.ok(row.keys.every((k) => !k.mine && k.here === (k.frame === Math.round(t * 30))));
  }
});

test('nearby chips use distinct properties, stable order, document ties and a reserved selection', () => {
  const tracks = KEYED.map((x) => ({ name: x.name, stops: x.ts.map((t) => ({ t })) }));
  const many = { name: 'baked', stops: Array.from({ length: 20000 }, (_, i) => ({ t: i / 1000 })) };
  const all = [...tracks, many];
  const names = (t: number, n: number, selected?: typeof many) => nearestProperties(all, t, n, selected).map((x) => x.name);
  assert.deepEqual(names(0, 2), ['angle', 'size']);
  assert.deepEqual(names(1.99, 2), ['fade', 'baked']);
  assert.deepEqual(names(2.01, 2), ['fade', 'baked']);
  assert.deepEqual(names(1.99, 2, tracks[0]), ['angle', 'baked']);
  assert.deepEqual(names(1.99, 2, { name: 'first', stops: [] }), ['first', 'baked']);
  assert.deepEqual(names(2, 0), []);
  assert.deepEqual(names(2, 5), ['angle', 'size', 'fade', 'baked']);
});

test('the strip shortens paths only where names stay unambiguous and formats every current kind', () => {
  const tracks = ['title/opacity', 'badge/bar/radius', 'badge/bar/w', 'other/bar/w', 'title/w'].map((name) => ({ name, label: name.split('/').join(' · ') }));
  assert.deepEqual([...chipTitles(tracks).values()], ['opacity', 'radius', 'badge · bar · w', 'other · bar · w', 'title · w']);
  assert.equal(readout(0, 'number', '°'), '0°');
  assert.equal(readout(123.45678, 'number', 'px'), '123.457px');
  assert.equal(readout(false, 'boolean'), 'false');
  assert.equal(readout('#bbff88', 'color'), '#bbff88');
  assert.equal(readout('one\ntwo', 'text'), 'one two');
  assert.equal(readout('media/luts/mist.cube', 'choice'), 'mist');
  assert.equal(readout(null, 'number'), '—');
});

test('the keyframe row with a value picked holds its keyframes alone', () => {
  const r = keyRow(KEYED, 'size', 1.5, 30);
  assert.equal(r.follows, 'size');
  assert.deepEqual(
    r.keys.map((k) => [k.frame, k.name, k.mine]),
    [
      [0, 'size', true],
      [90, 'size', true],
    ],
  );
  // a picked value with no keyframes: nothing followed
  assert.equal(keyRow(KEYED, 'tint', 0, 30).follows, null);
});

test('a dragged keyframe lands on a whole frame, between its neighbours and inside the element', () => {
  const ts = [0, 1.5, 3];
  // free between its neighbours, on a whole frame
  assert.equal(keyDrag(ts, 1.5, 1.01, 30, 0, 4), 1);
  // never onto or past the one before or after: a frame short of it
  assert.equal(keyDrag(ts, 1.5, -2, 30, 0, 4), 1 / 30);
  assert.equal(keyDrag(ts, 1.5, 3.4, 30, 0, 4), 89 / 30);
  // the last one: up to the element's end
  assert.equal(keyDrag(ts, 3, 9, 30, 0, 4), 4);
  assert.equal(keyDrag(ts, 0, -1, 30, 0, 4), 0);
});

test('a dense row: the plan is made once, and what follows the playhead is looked up in it', () => {
  // four values keyframed every 0.05 s for 90 s, two of them half a step later: about 7200 moments
  const fps = 60;
  const keyed = ['morph', 'rotation', 'width', 'height'].map((name, i) => ({
    name,
    ts: Array.from({ length: 1800 }, (_, k) => Math.round((k * 0.05 + (i >= 2 ? 0.025 : 0)) * fps) / fps),
  }));
  const plan = rowPlan(keyed, null, fps);
  assert.ok(plan.moments.length > 3000);
  for (let k = 0; k < 300; k++) {
    const t = (k * 0.3137) % 92;
    const tracks = keyed.map((x) => ({ name: x.name, stops: x.ts.map((t) => ({ t })) }));
    const expected = keyed
      .map((x) => ({ name: x.name, d: Math.min(...x.ts.map((v) => Math.abs(v - t))) }))
      .sort((a, b) => (Math.abs(a.d - b.d) < 1e-9 ? 0 : a.d - b.d));
    assert.equal(nearestProperties(tracks, t, 1)[0]?.name, expected[0]?.name);
  }
  // the moment on the playhead's frame, by binary search
  const f = plan.moments[1234]!.frame;
  assert.equal(momentOnFrame(plan, f), 1234);
  assert.equal(momentOnFrame(plan, -5), -1);
  // the moments in a window
  const [a, b] = momentsIn(plan, 10, 11);
  assert.ok(plan.ts[a]! >= 10 - 1e-3 && plan.ts[b - 1]! <= 11 + 1e-3);
  assert.ok(a === 0 || plan.ts[a - 1]! < 10 - 1e-3);
  assert.ok(b === plan.ts.length || plan.ts[b]! > 11 + 1e-3);
  // a picked value: its keyframes alone, followed whatever the playhead
  const one = rowPlan(keyed, 'width', fps);
  assert.equal(one.moments.length, 1800);
  assert.equal(one.picked, 'width');
  // rowKey says the same as keyRow did
  const r = keyRow(KEYED, null, 1.95, 30);
  const p = rowPlan(KEYED, null, 30);
  assert.deepEqual(
    p.moments.map((_, i) => rowKey(p, i, p.picked, Math.round(1.95 * 30))),
    r.keys,
  );
});

test('a press takes the nearest moment drawn, never its neighbour, within reach', () => {
  // moments every 0.05 s drawn 2 points apart: the press lands on the one under it, not the last one drawn
  const keyed = [{ name: 'x', ts: Array.from({ length: 400 }, (_, k) => k * 0.05) }];
  const plan = rowPlan(keyed, null, 60);
  const x = (t: number) => t * 40;
  for (const k of [3, 120, 399]) assert.equal(pressedMoment(plan, x(k * 0.05) + 0.6, x, 12), k);
  // nothing within reach
  assert.equal(pressedMoment(plan, -40, x, 12), -1);
  assert.equal(pressedMoment(rowPlan([], null, 60), 10, x, 12), -1);
});

test('how a moment is drawn follows the room it has: a band under 3 points, ticks to 12, diamonds from 12', () => {
  assert.equal(lookAt(1), 'band');
  assert.equal(lookAt(3), 'tick');
  assert.equal(lookAt(11.9), 'tick');
  assert.equal(lookAt(12), 'diamond');
  assert.equal(lookAt(Infinity), 'diamond');
});
