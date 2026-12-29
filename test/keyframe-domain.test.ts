// Deep-module interface tests for core/keyframe-domain.ts:
// verifies unbounded signed element-clock keys (negative & past-end), frame snapping,
// particle life-curve [0, 1] bounds with exact fractions, and clock-shift isolation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkKeyStops, isLifeCurve, keyClockOffset, keyDomain, resolveKeyAt, shiftKeyStops } from '../core/keyframe-domain.ts';
import { splitMotion } from '../core/tsx-split.ts';
import { valueOf } from '../core/tsx-values.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { editParamKeys, tsxParams } from '../studio/features/tsx-keys.ts';

test('clock domain allows negative and past-end times, snaps to whole frames, and shifts with clock', () => {
  const d = keyDomain('Rect', 'x');
  assert.deepEqual(d, { kind: 'clock', shiftsWithClock: true, range: null });
  assert.equal(isLifeCurve('Rect', 'x'), false);
  assert.equal(keyClockOffset('Rect', 'x', 1.5), 1.5);

  const neg = resolveKeyAt('Rect', 'x', -0.51, 30);
  assert.deepEqual(neg, { ok: true, at: -0.5 });

  const past = resolveKeyAt('Rect', 'x', 5.01, 30);
  assert.deepEqual(past, { ok: true, at: 5 });

  const nan = resolveKeyAt('Rect', 'x', Number.NaN, 30);
  assert.equal(nan.ok, false);
  assert.equal(!nan.ok && nan.refusal.code, 'key/invalid_time');

  assert.equal(checkKeyStops('Rect', 'x', [{ at: -2 }, { at: 0 }, { at: 10 }]), null);
  assert.deepEqual(shiftKeyStops('Rect', 'x', [{ at: 0 }, { at: 1 }], -0.5), [{ at: -0.5 }, { at: 0.5 }]);
});

test('life domain enforces [0, 1], preserves exact fractions, and never shifts on trims/splits/projection', () => {
  for (const attr of ['opacityOverLife', 'scaleOverLife']) {
    const d = keyDomain('Instances', attr);
    assert.deepEqual(d, { kind: 'life', shiftsWithClock: false, range: [0, 1] });
    assert.equal(isLifeCurve('Instances', attr), true);
    assert.equal(keyClockOffset('Instances', attr, 2.5), 0);

    // Fractions are not snapped to 30fps frames
    const frac = resolveKeyAt('Instances', attr, 0.25, 30);
    assert.deepEqual(frac, { ok: true, at: 0.25 });

    // Out-of-range values refuse with key/life_range
    for (const badAt of [-0.01, 1.01]) {
      const bad = resolveKeyAt('Instances', attr, badAt, 30);
      assert.equal(bad.ok, false);
      assert.equal(!bad.ok && bad.refusal.code, 'key/life_range');
    }

    assert.equal(checkKeyStops('Instances', attr, [{ at: 0 }, { at: 0.5 }, { at: 1 }]), null);
    assert.equal(checkKeyStops('Instances', attr, [{ at: -0.1 }])?.code, 'key/life_range');

    // Shifting does not alter [0, 1] life keys
    assert.deepEqual(shiftKeyStops('Instances', attr, [{ at: 0 }, { at: 1 }], -1.5), [{ at: 0 }, { at: 1 }]);
  }
});

test('splitting a particle layer preserves [0, 1] life curves while splitting clock keys', () => {
  const tree = parseTsx(`export default (
  <Composition id="c" width={640} height={360} fps={30} duration={4}>
    <Layer id="p" start={1} duration={2}>
      <Ellipse id="dot" w={10} h={10} fill="#ffffff" />
      <Emitter id="em" rate={[{ at: 0, value: 10 }, { at: 2, value: 30 }]} />
      <Solver id="sol" in={ref('em')} />
      <Instances id="inst" in={ref('sol')} of={ref('dot')} opacityOverLife={[{ at: 0, value: 1 }, { at: 1, value: 0 }]} />
      <Draw id="draw" in={[ref('inst')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);`);
  const parts = splitMotion(tree.root[0]!.children[0]!, 1, true, 30);
  assert.ok(Array.isArray(parts));
  const [head, tail] = parts;
  const stopsOf = (layer: typeof head, id: string, attr: string) => {
    const v = valueOf(layer.children.find((c) => c.id === id)!.attrs[attr]!, 30);
    assert.equal(v.kind, 'keys');
    return v.stops.map((s) => ({ at: s.at, value: s.value }));
  };
  assert.deepEqual(stopsOf(head, 'inst', 'opacityOverLife'), [
    { at: 0, value: 1 },
    { at: 1, value: 0 },
  ]);
  assert.deepEqual(stopsOf(tail, 'inst', 'opacityOverLife'), [
    { at: 0, value: 1 },
    { at: 1, value: 0 },
  ]);
  // Clock-domain Emitter.rate keys ARE split and shifted across the cut
  assert.deepEqual(stopsOf(head, 'em', 'rate'), [
    { at: 0, value: 10 },
    { at: 1, value: 20 },
  ]);
  assert.deepEqual(stopsOf(tail, 'em', 'rate'), [
    { at: 0, value: 20 },
    { at: 1, value: 30 },
  ]);
});

test('Studio tsxParams keeps life curves unshifted and refuses edits outside [0, 1]', () => {
  const tree = parseTsx(`export default (
  <Composition id="c" width={640} height={360} fps={30} duration={4}>
    <Layer id="p" start={2} duration={2}>
      <Ellipse id="dot" w={10} h={10} fill="#ffffff" />
      <Emitter id="em" rate={10} />
      <Solver id="sol" in={ref('em')} />
      <Instances id="inst" in={ref('sol')} of={ref('dot')} opacityOverLife={[{ at: 0, value: 1 }, { at: 1, value: 0 }]} />
      <Draw id="draw" in={[ref('inst')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);`);
  const p = tsxParams('compositions/c.tsx', tree, true);
  const life = p.params.find((x) => x.name === 'p/inst/opacityOverLife')!;
  assert.ok(life);
  assert.deepEqual(
    life.stops!.map((s) => s.t),
    [0, 1],
  );
  const src = '{[{ at: 0, value: 1 }, { at: 1, value: 0 }]}';
  assert.deepEqual(editParamKeys(life, src, { t: -0.2, value: 0.5 }, 30), { refused: 'life_range' });
  assert.deepEqual(editParamKeys(life, src, { t: 1.5, value: 0.5 }, 30), { refused: 'life_range' });
  const ok = editParamKeys(life, src, { t: 0.25, value: 0.5 }, 30);
  assert.ok('src' in ok);
  assert.match(ok.src, /at: 0\.25/);
});
