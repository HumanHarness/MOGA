// doctor's check of the engine: it draws one small frame, and moga serve goes on answering meanwhile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { engineStatus } from '../ops/engine-check.ts';
import { engineBinary } from '../ops/engine-render.ts';

test('the engine draws here where it is built, and has a fix where it is not', async () => {
  let turned = false;
  setImmediate(() => (turned = true));
  const engine = await engineStatus();
  // built, it draws here too, or every test that draws would fail
  assert.equal(engine.ok, fs.existsSync(engineBinary()), JSON.stringify(engine));
  assert.ok(engine.ok ? turned : engine.fix, engine.ok ? 'the process was held until the frame was drawn' : 'missing without a fix');
});
