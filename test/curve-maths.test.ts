// The curve area's maths (studio/features/curve-maths.ts): a quadratic kept as a cubic and read back, a handle dragged
// (time within the move, the value free), the engine's own curves sampled, and a scale that keeps every handle in view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeStops,
  bezOf,
  dragged,
  easeKind,
  fromQuad,
  inBox,
  isQuad,
  niceTicks,
  plot,
  progressAt,
  quadOf,
  segFrame,
  toQuad,
  toSegment,
  valueAt,
  viewsOf,
  yRange,
  type CurveStop,
} from '../studio/features/curve-maths.ts';
import { bezier, easeAt, easeSpec, feltSpring, spring } from '../core/core.ts';

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test('a quadratic is kept as the cubic [⅔Qx, ⅔Qy, ⅓+⅔Qx, ⅓+⅔Qy] and read back', () => {
  const b = fromQuad([0.3, 1.2]);
  assert.deepEqual(b, [0.2, 0.8, 0.533, 1.133]);
  assert.ok(isQuad(b));
  const [qx, qy] = quadOf(b);
  near(qx, 0.3);
  near(qy, 1.2);
  // a quadratic and its cubic draw the same curve
  for (const u of [0.1, 0.35, 0.5, 0.8]) {
    const s = (() => {
      // the quadratic's parameter at x = u, by bisection on x(s) = 2s(1-s)Qx + s²
      let lo = 0,
        hi = 1;
      for (let k = 0; k < 50; k++) {
        const m = (lo + hi) / 2;
        if (2 * m * (1 - m) * 0.3 + m * m < u) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    })();
    near(bezier(u, b), 2 * s * (1 - s) * 1.2 + s * s, 2e-3);
  }
  // a cubic that is not one; made one, its Q's time stays inside the move
  assert.ok(!isQuad([0.2, 0, 0, 1]));
  const q = toQuad([0.9, 0, 1, 1]);
  assert.ok(isQuad(q));
  assert.ok(quadOf(q)[0] <= 1 + 1e-3);
});

test('a handle dragged: its time clamped to the move, its value free, rounded as written', () => {
  assert.deepEqual(dragged([0.2, 0, 0, 1], '1', 1.4, -0.71234), [1, -0.712, 0, 1]);
  assert.deepEqual(dragged([0.2, 0, 0, 1], '2', -0.2, 1.5), [0.2, 0, 0, 1.5]);
  assert.deepEqual(dragged([0.2, 0, 0, 1], 'q', 0.5, 0.5), fromQuad([0.5, 0.5]));
});

test('the kind of curve into a keyframe', () => {
  assert.equal(easeKind([0.2, 0, 0, 1]), 'bezier');
  assert.equal(easeKind({ bezier: [0.2, 0, 0, 1] }), 'bezier');
  assert.equal(easeKind({ bounce: 0.2, dur: 0.5 }), 'spring');
  assert.equal(easeKind('outCubic'), 'curve');
  assert.equal(easeKind('linear'), 'linear');
  assert.equal(easeKind('{md.sys.motion.spring.standard.spatial.default}'), 'token');
  assert.equal(easeKind(undefined), 'token');
  assert.equal(bezOf('outCubic'), null);
});

const STOPS: CurveStop[] = [
  { t: 0, v: -120 },
  { t: 1.2, v: 0, ease: { bounce: 0.35, dur: 0.7 } },
  { t: 3, v: 40, ease: [0.3, 0, 0.2, 1] },
  { t: 4, v: 10, ease: 'outCubic' },
];

test("the curves are the engine's: a speed curve over its gap, a felt spring on its own time, a named curve", () => {
  near(progressAt(STOPS, 2, 1.2 + 0.9, {}), bezier(0.5, [0.3, 0, 0.2, 1]));
  const s = feltSpring(0.35, 0.7)!;
  near(progressAt(STOPS, 1, 0.4, {}), spring(0.4, s.stiffness, s.damping));
  near(progressAt(STOPS, 3, 3.5, {}), easeAt(easeSpec({ ease: 'outCubic', dur: 1 }, {}), 0.5));
  // the value: from each stop, eased into the next
  near(valueAt(STOPS, 2.1, {}), 0 + 40 * bezier(0.5, [0.3, 0, 0.2, 1]));
  near(valueAt(STOPS, 5, {}), 10);
  // a spring token, resolved from the tokens
  const tokens = {
    'a.spring': { type: 'spring', value: { stiffness: 380, damping: 0.8 } },
  };
  const st: CurveStop[] = [
    { t: 0, v: 0 },
    { t: 1, v: 1, ease: '{a.spring}' },
  ];
  near(progressAt(st, 1, 0.2, tokens), spring(0.2, 380, 0.8));
  // a project's cubicBezier token spans the keyframe's gap, as an inline one does
  const bt = { 'ease.mine': { type: 'cubicBezier', value: [0.4, 0, 0.2, 1] } };
  near(
    progressAt(
      [
        { t: 0, v: 0 },
        { t: 2, v: 1, ease: '{ease.mine}' },
      ],
      1,
      1,
      bt,
    ),
    bezier(0.5, [0.4, 0, 0.2, 1]),
  );
  assert.deepEqual(viewsOf(STOPS), ['value', 'speed']);
  assert.deepEqual(
    viewsOf([
      { t: 0, v: '#fff' },
      { t: 1, v: '#000' },
    ]),
    ['speed'],
  );
});

test('the scale holds every handle, so none leaves the plot', () => {
  const st: CurveStop[] = [
    { t: 0, v: 0 },
    { t: 1, v: 100, ease: [0.2, 2.5, 0.8, -1.5] },
  ];
  const [lo, hi] = yRange(st, 'value', {}, [0, 1]);
  assert.ok(lo < -150 && hi > 250);
  const [slo, shi] = yRange(st, 'speed', {}, [0, 1]);
  assert.ok(slo < -1.5 && shi > 2.5);
  // a flat value still gets a span
  const [flo, fhi] = yRange([{ t: 0, v: 5 }], 'value', {}, [0, 1]);
  assert.ok(flo < 5 && fhi > 5);
  assert.deepEqual(niceTicks(0, 100), [0, 25, 50, 75, 100]);
});

test("a handle's place on the plot and back; a box picks the keyframes it covers; the playhead's keyframe by default", () => {
  const p = plot({
    left: 50,
    width: 400,
    from: 0,
    to: 4,
    top: 10,
    bottom: 210,
    range: [-150, 50],
  });
  const f = segFrame(STOPS, 2, 'value', p)!;
  const [x, y] = f.px(0.3, 0);
  near(x, p.x(1.2 + 0.3 * 1.8));
  near(y, p.y(0));
  const [u, yy] = f.uy(x, y);
  near(u, 0.3);
  near(yy, 0);
  // a move that goes nowhere has no handles in value view
  assert.equal(
    segFrame(
      [
        { t: 0, v: 1 },
        { t: 1, v: 1, ease: [0, 0, 1, 1] },
      ],
      1,
      'value',
      p,
    ),
    null,
  );
  const pts = STOPS.map((s, i) => ({ i, x: p.x(s.t), y: p.y(Number(s.v)) }));
  assert.deepEqual(inBox(pts, { x0: p.x(1), y0: 0, x1: p.x(3.5), y1: 300 }), [1, 2]);
  assert.deepEqual(activeStops(STOPS, [], 90, 30), [2]);
  assert.deepEqual(activeStops(STOPS, [], 0, 30), []);
  assert.deepEqual(activeStops(STOPS, [3, 0, 1], 0, 30), [1, 3]);
});

test('the line from a keyframe to its handle is near a press along it, and only within its ends', () => {
  near(toSegment(50, 6, 0, 0, 100, 0), 6, 1e-9);
  near(toSegment(50, 0, 0, 0, 100, 0), 0, 1e-9);
  near(toSegment(-8, 0, 0, 0, 100, 0), 8, 1e-9);
  near(toSegment(103, 4, 0, 0, 100, 0), 5, 1e-9);
  near(toSegment(3, 4, 0, 0, 0, 0), 5, 1e-9);
});

test("a keyframe's curve saved to the project: the token that names the same curve, under a free id", async () => {
  const { asToken, easeRef } = await import('../studio/features/curve-presets.ts');
  assert.deepEqual(asToken([0.2, 0, 0, 1], {}), {
    type: 'cubicBezier',
    value: [0.2, 0, 0, 1],
  });
  assert.deepEqual(asToken('linear', {}), {
    type: 'cubicBezier',
    value: [0, 0, 1, 1],
  });
  assert.deepEqual(asToken({ bounce: 0.3, dur: 0.6 }, {}), {
    type: 'spring',
    value: { bounce: 0.3, dur: 0.6 },
  });
  assert.deepEqual(asToken('outBack(1.7)', {}), {
    type: 'curve',
    value: { curve: 'outBack(1.7)' },
  });
  assert.deepEqual(
    asToken('{m.s}', {
      'm.s': { type: 'spring', value: { stiffness: 380, damping: 0.8 } },
    }),
    {
      type: 'spring',
      value: { stiffness: 380, dampingRatio: 0.8 },
    },
  );
  assert.equal(
    asToken('{ease.mine}', {
      'ease.mine': { type: 'cubicBezier', value: [0, 0, 1, 1] },
    }),
    null,
  );
  assert.equal(easeRef('Soft Landing!', new Set()), '{ease.soft-landing}');
  assert.equal(easeRef('Soft landing', new Set(['{ease.soft-landing}'])), '{ease.soft-landing-2}');
  assert.equal(easeRef('柔和落地', new Set(['{ease.curve-1}'])), '{ease.curve-2}');
});
