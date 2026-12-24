// A value tuned by hand (studio/features/value-tune.ts): the stage hears it in the turn it was set, the latest
// value only; the stage draws a tuned value in place of the document's own (runtime/props.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnGate, sameValue } from '../studio/features/value-tune.ts';
import { compile, layersOf } from '../core/core.ts';
import { propsOf, tune } from '../runtime/props.ts';

/** A turn of JS over: what it queued has run. */
const turn = () => new Promise<void>((r) => setImmediate(r));

test('each move of a drag reaches the stage in its own turn, however close they come, the latest of a turn only', async () => {
  const sent: number[] = [];
  const g = turnGate<number>((v) => sent.push(v));
  g.push(1);
  g.push(2);
  g.push(3);
  assert.deepEqual(sent, [], 'one post for a turn, however many values it sets');
  await turn();
  assert.deepEqual(sent, [3]);
  // two moves within one display frame, then more: none waits for a frame, or each after it would show one late (#1834)
  for (const v of [4, 5, 6]) {
    g.push(v);
    await turn();
    assert.equal(sent.at(-1), v);
  }
  g.push(7);
  g.drop();
  await turn();
  assert.deepEqual(sent, [3, 4, 5, 6], 'Escape discards the value not yet said');
});

test('a dropped value is never said, and the gate takes pushes again after', async () => {
  const sent: (string | null)[] = [];
  const g = turnGate<string | null>((v) => sent.push(v));
  g.push('a');
  g.drop();
  g.push(null);
  await turn();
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
