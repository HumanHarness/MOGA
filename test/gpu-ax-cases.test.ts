import assert from 'node:assert/strict';
import test from 'node:test';
import { at, compile, initSync } from '../engine/format/dist/full/moga_format.js';
import bytes from '../engine/format/dist/full/moga_format_bytes.js';
import { generateCases, materialize, MAX_CASES, MAX_SEED, parseCase, shrinkCase, type GpuCase } from '../engine/ax/cases.ts';

initSync({ module: Buffer.from(bytes, 'base64') });
const files = (run: { source: string; files?: Record<string, string> }) => JSON.stringify({ 'case.tsx': run.source, ...run.files });
const [mip, slots, control] = generateCases(1, 3);

test('GPU cases replay from bounded data and compile with the engine without a GPU', () => {
  const cases = generateCases(0, MAX_CASES);
  assert.deepEqual(cases.slice(0, 12), generateCases(0, 12));
  assert.notDeepEqual(cases.slice(3, 12), generateCases(MAX_SEED, 12).slice(3));
  for (const c of cases) {
    const replay = parseCase(JSON.parse(JSON.stringify(c)));
    assert.deepEqual(replay, c);
    const { a, b } = materialize(replay);
    assert.equal(a.to, b.to);
    for (const run of a.source === b.source ? [a] : [a, b]) {
      const { composition, diagnostics } = JSON.parse(compile('case.tsx', files(run)));
      assert.deepEqual(diagnostics, []);
      assert.ok(composition.elements.length > 0);
      assert.ok(a.to < composition.fps * composition.duration);
    }
  }
});

test('the image changes scale on playback and reaches the same transform as the static control', () => {
  const { a, b, media } = materialize(mip);
  assert.equal(media, 'examples/product-ui');
  assert.equal(a.source, b.source);
  assert.deepEqual([a.from, a.to, b.from, b.to], [0, 1, 1, 1]);
  const [first, last] = JSON.parse(at('case.tsx', files(a), '[0,1]')).frames;
  assert.deepEqual(first[0].matrix.slice(0, 4), [0.32, 0, 0, 0.2]);
  assert.deepEqual(last[0].matrix.slice(0, 4), [0.32, 0, 0, 1]);
  assert.deepEqual(JSON.parse(at('case.tsx', files(materialize(control).a), '[0,1]')).frames, [last, last]);
});

test('only the covered bar changes width, even after reducing 28 siblings to one', async () => {
  const { value, attempts } = await shrinkCase(slots, async () => true, 1);
  assert.equal(attempts, 1);
  for (const [c, count] of [
    [slots, 28],
    [value, 1],
  ] as const) {
    const { a, b } = materialize(c);
    assert.equal(a.source.match(/<Layer id="g\d+"/g)?.length, count);
    assert.notEqual(a.source, b.source);
    assert.equal(a.source.replace('w={572}', 'w={573}'), b.source);
  }
});

test('shrinking preserves the target and respects the failure predicate and attempt limit', async () => {
  const original: GpuCase = { family: 'layers', frame: 4, from: 0, depth: 4, width: 64, clip: true, blur: 1 };
  const keep = async (c: GpuCase) => c.family === 'layers' && c.from <= 2 && c.depth >= 2 && c.clip;
  const limited = await shrinkCase(original, keep, 2);
  assert.deepEqual(limited, { value: { ...original, from: 2 }, attempts: 2 });
  assert.equal(materialize(limited.value).a.source, materialize(original).a.source);
  const reduced = await shrinkCase(original, keep, 32);
  assert.deepEqual(reduced.value, { ...original, from: 2, depth: 2, blur: 0 });
  assert.deepEqual(await shrinkCase(slots, async () => false, 3), { value: slots, attempts: 3 });
  await assert.rejects(
    shrinkCase(
      slots,
      async () => {
        throw new Error('draw failed');
      },
      1,
    ),
    /draw failed/,
  );
});

test('replay rejects arbitrary source, invalid numbers, oversized cases and empty history', () => {
  for (const value of [
    null,
    {},
    { ...mip, source: 'throw' },
    { ...mip, scaleX: '1' },
    { ...mip, from: 1 },
    { ...slots, width: 572.5 },
    { ...slots, cards: 29 },
  ])
    assert.throws(() => parseCase(value));
  assert.throws(() => generateCases(-1, 1));
  assert.throws(() => generateCases(MAX_SEED + 1, 1));
  assert.throws(() => generateCases(0, 0));
  assert.throws(() => generateCases(0, MAX_CASES + 1));
});
