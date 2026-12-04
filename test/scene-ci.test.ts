import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, reached } from '../scripts/scene-ci.ts';

test('scene CI renders the example projects a change can reach: its own, none, or all of them', () => {
  assert.deepEqual(reached(['examples/tobs/compositions/teaser.json', 'examples/depth/moga.json']), ['tobs', 'depth']);
  assert.deepEqual(reached(['examples/sample/moga.json']), [], 'an example scene CI does not render');
  assert.deepEqual(reached(['README.md', 'studio/app.tsx', 'hub/worker.ts', 'test/ops.test.ts', 'agent/turn.ts']), []);
  assert.deepEqual(reached(['examples/tobs/x.json', 'runtime/runtime.ts']), PROJECTS);
  assert.deepEqual(reached(['pnpm-lock.yaml']), PROJECTS);
});
