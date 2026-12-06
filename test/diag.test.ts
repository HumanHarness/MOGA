// Diagnosis spans: off they cost nothing and keep nothing; on they are kept, summed, and a delay set for one span
// is spent inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const run = (env: Record<string, string>) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import * as d from './runtime/diag.ts';
         for (let i = 0; i < 20; i++) d.span('a.step', () => 0);
         d.span('b.step', () => 0);
         await d.span('c.step', async () => 0);
         console.log(JSON.stringify({ on: d.on, summary: d.summary() }));`,
      ],
      { env: { ...process.env, ...env }, encoding: 'utf8' },
    ),
  );

test('off, nothing is kept', () => {
  const env = { ...process.env };
  delete env.MOGA_DIAG;
  const r = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import * as d from './runtime/diag.ts'; d.span('a.step', () => 0); console.log(JSON.stringify({ on: d.on, summary: d.summary() }))`,
      ],
      {
        env,
        encoding: 'utf8',
      },
    ),
  );
  assert.equal(r.on, false);
  assert.deepEqual(r.summary, {});
});

test('on, spans are counted, and a delay is spent in its span only', () => {
  const r = run({ MOGA_DIAG: 'b.step:15' });
  assert.equal(r.on, true);
  assert.equal(r.summary['a.step'].n, 20);
  assert.equal(r.summary['c.step'].n, 1);
  assert.ok(r.summary['b.step'].total >= 15, `b.step took ${r.summary['b.step'].total} ms`);
  assert.ok(r.summary['a.step'].total < 15);
});

test('the tally counts every element painted, and as still the ones whose box did not change', async () => {
  const d = await import('../runtime/diag.ts');
  const a = {},
    b = {};
  const before = { ...d.tally };
  d.box(a, { x: 1 }, '');
  d.box(b, { x: 1 }, '');
  d.box(a, { x: 1 }, '');
  d.box(b, { x: 2 }, '');
  d.box(a, { x: 1 }, '');
  assert.equal(d.tally.painted - before.painted, 5);
  // a's second and third frames, nothing of b's
  assert.equal(d.tally.still - before.still, 2);
});
