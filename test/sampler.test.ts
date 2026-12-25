// A value's keyframes compiled once (core/sampler.ts): read anywhere it gives what keyedAt gives over the same
// segments, finds stops by binary search, samples a window in one walk, and knows the stops' least and greatest values
// over any stretch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyedAt } from '../core/core.ts';
import { segmentsOf, type Stop } from '../core/params.ts';
import { sampler } from '../core/sampler.ts';
import type { CompiledSegment, Tokens } from '../core/types.ts';

const TOKENS: Tokens = {
  'md.sys.motion.spring.standard.spatial.default': { type: 'spring', value: { stiffness: 700, damping: 0.9 } },
  'brand.blue': { type: 'color', value: '#0000ff' },
} as unknown as Tokens;
const keyed = (stops: Stop[], t: number) => keyedAt(segmentsOf('v', stops) as CompiledSegment[], stops[0]!.v as never, t, TOKENS, 'light');

// every kind of ease: a speed curve, a spring token, a felt spring, a named curve, linear, a stop with none (the
// standard spring), one that jumps (an unknown token) and two stops on one moment
const STOPS: Stop[] = [
  { t: 0.2, v: 10 },
  { t: 0.7, v: 40, ease: [0.2, 0, 0, 1] },
  { t: 1.1, v: -5, ease: '{md.sys.motion.spring.standard.spatial.default}' },
  { t: 1.6, v: 20, ease: { bounce: 0.3, dur: 0.4 } },
  { t: 2.0, v: 25, ease: 'outCubic' },
  { t: 2.4, v: 0, ease: 'linear' },
  { t: 2.9, v: 12 },
  { t: 3.3, v: 30, ease: '{md.sys.motion.unknown}' },
  { t: 3.3, v: 31, ease: 'linear' },
  { t: 3.9, v: 2, ease: [0.4, 1.6, 0.6, 1] },
];

const close = (a: number, b: number, at: string) => assert.ok(Math.abs(a - b) < 1e-9, `${a} for ${b} ${at}`);

test('read anywhere, a sampler gives what keyedAt gives', () => {
  const s = sampler(STOPS, TOKENS);
  for (let t = -0.5; t <= 5; t += 0.0137) close(s.numberAt(t), Number(keyed(STOPS, t)), `at ${t}`);
  // on each stop exactly
  for (const x of STOPS) assert.equal(s.numberAt(x.t), Number(keyed(STOPS, x.t)), `on ${x.t}`);
});

test('colours and tokens move as keyedAt moves them', () => {
  const stops: Stop[] = [
    { t: 0, v: '#ff0000' },
    { t: 1, v: '{brand.blue}', ease: 'linear' },
  ];
  const s = sampler(stops, TOKENS);
  for (const t of [-1, 0, 0.25, 0.5, 1, 2]) assert.equal(s.at(t), keyed(stops, t));
});

test('one stop, or none', () => {
  assert.equal(sampler([{ t: 1, v: 7 }], TOKENS).numberAt(0), 7);
  assert.equal(sampler([{ t: 1, v: 7 }], TOKENS).numberAt(3), 7);
  const none = sampler([], TOKENS);
  assert.equal(none.numberAt(1), 0);
  assert.equal(none.nearest(1), -1);
  assert.equal(none.extent(0, 1), null);
});

test('stops out of order are read in time order', () => {
  const shuffled = [STOPS[3]!, STOPS[0]!, STOPS[5]!, STOPS[1]!, STOPS[2]!, STOPS[4]!];
  const s = sampler(shuffled, TOKENS);
  const sorted = [...shuffled].sort((a, b) => a.t - b.t);
  for (let t = 0; t <= 3; t += 0.05) close(s.numberAt(t), Number(keyed(sorted, t)), `at ${t}`);
});

test('before, after and nearest find stops by their moment', () => {
  const s = sampler(STOPS, TOKENS);
  assert.equal(s.before(0.1), -1);
  assert.equal(s.before(0.2), 0);
  assert.equal(s.before(0.69), 0);
  assert.equal(s.before(3.3), 8);
  assert.equal(s.after(3.3), 7);
  assert.equal(s.after(9), STOPS.length);
  assert.equal(s.nearest(-4), 0);
  assert.equal(s.nearest(0.44), 0);
  assert.equal(s.nearest(0.46), 1);
  // halfway: the earlier
  assert.equal(
    sampler(
      [
        { t: 1, v: 0 },
        { t: 2, v: 1 },
      ],
      TOKENS,
    ).nearest(1.5),
    0,
  );
  assert.equal(s.nearest(99), STOPS.length - 1);
});

test('a window sampled in one walk is the value at each of its moments', () => {
  const s = sampler(STOPS, TOKENS);
  const got = s.sample(-0.3, 4.4, 300);
  assert.equal(got.length, 301);
  for (let j = 0; j <= 300; j++) {
    const t = -0.3 + (4.7 * j) / 300;
    assert.ok(Math.abs(got[j]! - Number(keyed(STOPS, t))) < 1e-9, `sample ${j}`);
  }
});

test("the stops' least and greatest values over a stretch", () => {
  const s = sampler(STOPS, TOKENS);
  assert.deepEqual(s.extent(0, 9), [-5, 40]);
  assert.deepEqual(s.extent(1.5, 2.5), [0, 25]);
  assert.deepEqual(s.extent(0.7, 0.7), [40, 40]);
  assert.equal(s.extent(0.3, 0.6), null);
  // against a plain scan, over many stretches of a long run
  const run: Stop[] = Array.from({ length: 777 }, (_, i) => ({ t: i * 0.05, v: Math.sin(i * 0.37) * 100 + i * 0.1 }));
  const r = sampler(run, TOKENS);
  for (let k = 0; k < 200; k++) {
    const a = (k * 7.13) % 38,
      b = a + ((k * 3.7) % 20);
    const vs = run.filter((x) => x.t >= a && x.t <= b).map((x) => x.v as number);
    assert.deepEqual(r.extent(a, b), vs.length ? [Math.min(...vs), Math.max(...vs)] : null);
  }
});

test('a dense run reads fast: 5000 stops, a value at each of 2000 pixels', () => {
  const run: Stop[] = Array.from({ length: 5000 }, (_, i) => ({ t: i * 0.02, v: Math.sin(i / 40) * 300, ease: [0.33, 0, 0.67, 1] }));
  const t0 = performance.now();
  const s = sampler(run, TOKENS);
  for (let k = 0; k < 20; k++) {
    s.sample(0, 100, 2000);
    for (let x = 0; x < 2000; x++) s.numberAt(x * 0.05);
  }
  // keyedAt alone takes seconds for this (a sort and a parse per read); compiled it is a few milliseconds a pass
  assert.ok(performance.now() - t0 < 1000, `${performance.now() - t0} ms`);
});
