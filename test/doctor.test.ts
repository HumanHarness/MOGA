// doctor: what MOGA needs beyond its npm packages, each with the command that meets it. Fast: it only looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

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

test('Chromium is asked for only where what is still in JSON is drawn', async () => {
  const was = process.env.MOGA_JSON_STAGE;
  delete process.env.MOGA_JSON_STAGE;
  try {
    const r = (await registry.run('doctor', {}, { surface: 'cli' } as never)) as { checks: { id: string }[] };
    assert.deepEqual(
      r.checks.map((c) => c.id),
      ['node', 'ffmpeg'],
    );
    const ctx = createContext(tmpProject());
    try {
      ctx.project.put('compositions', 'json-film', { meta: { width: 64, height: 36, fps: 30, dur: 1 }, layers: [] } as never);
      await assert.rejects(ctx.renderer.stills({ composition: 'json-film' }, [0], { outDir: ctx.outDir }), /still in the JSON format.*convert_project/s);
      await assert.rejects(ctx.renderer.page({ composition: 'json-film' }), /still in the JSON format/);
    } finally {
      await ctx.renderer.close();
    }
    // the converter's own, which draws once what the engine has no element for
    const bake = createContext(tmpProject(), { converts: true });
    assert.match(await bake.renderer.stage(), /^http:/);
    await bake.renderer.close();
  } finally {
    process.env.MOGA_JSON_STAGE = was;
  }
});
