// doctor: what MOGA needs beyond its npm packages, each with the command that meets it. Fast: it only looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createContext } from '../ops/context.ts';
import { engineStatus } from '../ops/engine-check.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

test('doctor names every need, and the command for each one that is missing', async () => {
  const r = (await registry.run('doctor', {}, { surface: 'cli' } as never)) as { ok: boolean; checks: { id: string; ok: boolean; fix?: string }[] };
  assert.deepEqual(
    r.checks.map((c) => c.id),
    ['node', 'chromium', 'engine', 'ffmpeg'],
  );
  assert.equal(r.checks[0].ok, true); // this Node runs the tests, so it is new enough
  for (const c of r.checks) assert.ok(c.ok || c.fix, `${c.id} is missing without a fix`);
  // built, it draws here too, or every test that draws would fail
  assert.equal(r.checks[2]!.ok, fs.existsSync(engineBinary()), JSON.stringify(r.checks[2]));
  assert.equal(
    r.ok,
    r.checks.every((c) => c.ok),
  );
});

test('MOGA goes on answering while the engine draws its test frame', { skip: fs.existsSync(engineBinary()) ? false : 'needs moga-gpu built' }, async () => {
  let turned = false;
  setImmediate(() => (turned = true));
  assert.ok((await engineStatus()).ok);
  assert.ok(turned, 'the process was held until the frame was drawn');
});

test('Chromium is asked for only where what is still in JSON is drawn', async () => {
  const was = process.env.MOGA_JSON_STAGE;
  delete process.env.MOGA_JSON_STAGE;
  try {
    const r = (await registry.run('doctor', {}, { surface: 'cli' } as never)) as { checks: { id: string }[] };
    assert.deepEqual(
      r.checks.map((c) => c.id),
      ['node', 'engine', 'ffmpeg'],
    );
    const ctx = createContext(tmpProject());
    try {
      ctx.project.put('compositions', 'json-film', { meta: { width: 64, height: 36, fps: 30, dur: 1 }, layers: [] } as never);
      await assert.rejects(ctx.renderer.stills({ composition: 'json-film' }, [0], { outDir: ctx.outDir }), /still in the JSON format.*convert_project/s);
      await assert.rejects(ctx.renderer.page({ composition: 'json-film' }), /still in the JSON format/);
    } finally {
      await ctx.renderer.close();
    }
  } finally {
    process.env.MOGA_JSON_STAGE = was;
  }
});
