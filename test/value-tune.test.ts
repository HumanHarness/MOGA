// A value tuned by hand (studio/features/value-tune.ts): the stage hears it at most once a display frame, the latest
// value only; closing it writes it once, only when it changed from what it held as it opened; the stage draws a tuned
// value in place of the document's own (runtime/props.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameGate, sameValue, toWrite } from '../studio/features/value-tune.ts';
import { compile, layersOf } from '../core/core.ts';
import { propsOf, tune } from '../runtime/props.ts';

/** A display clock run by hand: each tick runs what waits for the next frame. */
function clock() {
  let waiting: (() => void)[] = [];
  return {
    frame: (f: () => void) => void waiting.push(f),
    tick() {
      const run = waiting;
      waiting = [];
      for (const f of run) f();
    },
    get pending() {
      return waiting.length;
    },
  };
}

test('a frame hears the latest value pushed during it, once', () => {
  const c = clock();
  const sent: number[] = [];
  const g = frameGate<number>((v) => sent.push(v), c.frame);
  g.push(1);
  g.push(2);
  g.push(3);
  assert.equal(c.pending, 1, 'one frame asked for, however many pushes');
  assert.deepEqual(sent, [], 'nothing before the frame');
  c.tick();
  assert.deepEqual(sent, [3]);
  c.tick();
  assert.deepEqual(sent, [3], 'nothing pushed: nothing said');
  g.push(4);
  c.tick();
  g.push(5);
  g.push(6);
  c.tick();
  assert.deepEqual(sent, [3, 4, 6]);
});

test('a dropped value is never said, and the gate takes pushes again after', () => {
  const c = clock();
  const sent: (string | null)[] = [];
  const g = frameGate<string | null>((v) => sent.push(v), c.frame);
  g.push('a');
  g.drop();
  c.tick();
  assert.deepEqual(sent, []);
  g.push(null);
  c.tick();
  assert.deepEqual(sent, [null], 'null is a value too (the document again)');
});

test('the same value: numbers within a millionth, anything else by its JSON', () => {
  assert.ok(sameValue(90, 90));
  assert.ok(sameValue(0.1 + 0.2, 0.3));
  assert.ok(!sameValue(90, 90.01));
  assert.ok(sameValue('{md.sys.color.primary}', '{md.sys.color.primary}'));
  assert.ok(!sameValue('{md.sys.color.primary}', '#ff0000'));
  assert.ok(sameValue(true, true));
  assert.ok(!sameValue(true, false));
  assert.ok(!sameValue(1, '1'));
});

test('closing writes the tuned value only when it was tuned and changed', () => {
  // never touched: nothing written (no history entry)
  assert.equal(toWrite('angle', 90, {}), null);
  assert.equal(toWrite('angle', 90, { size: 200 }), null, "another value's draft is not this one's");
  // moved and back again: nothing written
  assert.equal(toWrite('angle', 90, { angle: 90 }), null);
  assert.equal(toWrite('angle', 90, { angle: 90 + 1e-9 }), null);
  // moved: written once, the value it ended on
  assert.deepEqual(toWrite('angle', 90, { angle: 120 }), { value: 120 });
  assert.deepEqual(toWrite('tint', '{md.sys.color.primary}', { tint: '#336699' }), { value: '#336699' });
  assert.deepEqual(toWrite('glow', true, { glow: false }), { value: false });
});

test('the stage draws a tuned value in place of the keyframed one at every time, until it is taken back', () => {
  const c = compile(
    {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
      elements: [
        {
          id: 'spin',
          type: 'code',
          start: 0,
          end: 2,
          props: { html: '', 'param:size': 100, 'param:tint': '#000000' },
          anim: [{ prop: 'param:angle', from: 0, to: 90, at: 0, dur: 1, ease: 'linear' }],
        },
      ],
    } as never,
    { color: { red: { $value: '#ff0000' } } } as never,
  );
  const l = layersOf(c).find((x) => x.id === 'spin')!;
  assert.equal(propsOf(l, 0.5, c, 'light')['param:angle'], 45);
  tune({ spin: { 'param:angle': 200, 'param:tint': '{color.red}' } });
  try {
    for (const t of [0, 0.5, 1.5]) assert.equal(propsOf(l, t, c, 'light')['param:angle'], 200);
    assert.equal(propsOf(l, 0.5, c, 'light')['param:tint'], '#ff0000', 'a tuned token drawn as its colour');
    assert.equal(propsOf(l, 0.5, c, 'light')['param:size'], 100, 'what was not tuned stays');
  } finally {
    tune(null);
  }
  assert.equal(propsOf(l, 0.5, c, 'light')['param:angle'], 45);
});
