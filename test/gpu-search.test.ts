import assert from 'node:assert/strict';
import { test } from 'node:test';
import { materialize, parseCase, type Slots } from '../engine/ax/cases.ts';
import { runSearch, search } from '../engine/ax/search.ts';
import { classify } from '../engine/ax/verify.ts';

// Move the synthetic transition to check that the search follows observations.
function transition(edge: number) {
  return ({ width, cards }: Slots, dir: string) => {
    const textureCount = [width > edge ? 2 : 4, width + 1 > edge ? 2 : 4] as const;
    const clearPixels = [100, width === edge ? 100 + cards * 100 : 100] as const;
    const pixels = { changed: 0, over1: 0, worst: 0, first: null };
    return {
      status: classify(pixels, ...clearPixels),
      pixels,
      clearPixels,
      textureCount,
      frame: 0,
      mipBindings: [0, 0],
      adapter: { name: 'test', backend: 'test' },
      dir,
    };
  };
}

test('the next width follows observed texture sharing and a rising score grows the input', () => {
  const lower = search(1, 10, 'run', transition(380));
  const higher = search(1, 10, 'run', transition(828));
  assert.deepEqual(lower, search(1, 10, 'run', transition(380)));
  assert.equal(lower.trials[0].input.width, higher.trials[0].input.width);
  assert.ok(lower.trials[1].input.width < lower.trials[0].input.width);
  assert.ok(higher.trials[1].input.width > higher.trials[0].input.width);
  for (const [result, edge] of [
    [lower, 380],
    [higher, 828],
  ] as const) {
    assert.equal(result.status, 'warning');
    assert.equal(result.trials.length, 10);
    assert.equal(result.best?.input.width, edge);
    assert.equal(result.best?.extraPixels, 2800);
    assert.equal(result.reduced?.input.cards, 1);
    assert.equal(result.reduced?.extraPixels, 100);
    assert.notEqual(result.reduced?.replay, result.best?.replay);
  }
});

test('every attempted pair fits the budget and replays as a single covered change', () => {
  for (const seed of [0, 1, 2, 3, 0xffff_ffff]) {
    for (let budget = 1; budget <= 18; budget++) {
      const result = search(seed, budget, 'run', transition(380));
      assert.ok(result.trials.length > 0 && result.trials.length <= budget);
      for (const { input } of result.trials) {
        const { a, b } = materialize(parseCase(input));
        assert.equal(a.source.replace('id="pbar" w={' + input.width + '}', 'id="pbar" w={' + (input.width + 1) + '}'), b.source);
      }
    }
  }
  const slots = { family: 'slots', width: 380, cards: 2 } as const;
  assert.deepEqual(materialize(slots), materialize({ ...slots, height: 120 }));
  for (const height of [55, 249, 130.5, '120']) assert.throws(() => parseCase({ ...slots, height }), /height/);
  for (const budget of ['0', '41', '1.5']) assert.throws(() => runSearch(['--budget', budget]), /integer/);
});

test('a mismatch during search or reduction cannot win and a failed draw stays an error', () => {
  for (const count of [2, 1]) {
    const result = search(1, 12, 'run', (input, dir) => {
      const r = transition(380)(input, dir);
      if (input.width === 380 && input.cards === count) return { ...r, pixels: { ...r.pixels, changed: 1, worst: 1 }, status: 'mismatch' };
      return r;
    });
    assert.equal(result.status, 'mismatch');
    assert.equal(result.trials.at(-1)?.extraPixels, null);
    assert.equal(result.reduced, undefined);
    if (count === 2) assert.equal(result.best, undefined);
  }
  const failed = search(1, 8, 'run', () => {
    throw new Error('missing media');
  });
  assert.equal(failed.status, 'error');
  assert.equal(failed.error, 'missing media');
  assert.equal(failed.trials.length, 0);
  const none = search(1, 40, 'run', transition(0));
  assert.equal(none.status, 'pass');
  assert.equal(none.best, undefined);
});

test('adapter changes and unstable reductions leave the run incomplete', () => {
  let calls = 0;
  const changed = search(1, 10, 'run', (input, dir) => {
    const r = transition(380)(input, dir);
    if (calls++) r.adapter.name = 'another device';
    return r;
  });
  assert.equal(changed.status, 'error');
  assert.match(changed.error!, /Adapter/);
  assert.equal(changed.trials.length, 1);

  let reductions = 0;
  const unstable = search(1, 10, 'run', (input, dir) => {
    const edge = input.cards === 1 && ++reductions > 1 ? 0 : 380;
    return transition(edge)(input, dir);
  });
  assert.equal(unstable.status, 'error');
  assert.match(unstable.error!, /reproduce/);
  assert.equal(unstable.reduced, undefined);
});
