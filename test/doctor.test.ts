// doctor: what MOGA needs beyond its npm packages, each with the command that meets it. Fast: it only looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';

test('doctor names every need, and the command for each one that is missing', async () => {
  const r = (await registry.run('doctor', {}, { surface: 'cli' } as never)) as { ok: boolean; checks: { id: string; ok: boolean; fix?: string }[] };
  assert.deepEqual(
    r.checks.map((c) => c.id),
    ['node', 'chromium', 'ffmpeg'],
  );
  assert.equal(r.checks[0].ok, true); // this Node runs the tests, so it is new enough
  for (const c of r.checks) assert.ok(c.ok || c.fix, `${c.id} is missing without a fix`);
  assert.equal(
    r.ok,
    r.checks.every((c) => c.ok),
  );
});
