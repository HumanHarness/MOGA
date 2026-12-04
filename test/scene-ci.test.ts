import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, reached } from '../scripts/scene-ci.ts';
import { reaches, SKIP } from '../scripts/changes.ts';

test('scene CI renders the example projects a change can reach: its own, none, or all of them', () => {
  assert.deepEqual(reached(['examples/tobs/compositions/teaser.json', 'examples/depth/moga.json']), ['tobs', 'depth']);
  assert.deepEqual(reached(['examples/sample/moga.json']), [], 'an example scene CI does not render');
  assert.deepEqual(reached(['README.md', 'studio/app.tsx', 'hub/worker.ts', 'test/ops.test.ts', 'agent/turn.ts']), []);
  assert.deepEqual(reached(['examples/tobs/x.json', 'runtime/runtime.ts']), PROJECTS);
  assert.deepEqual(reached(['pnpm-lock.yaml']), PROJECTS);
});

test('pnpm check skips the tests a change cannot reach: docs reach none, the Studio no render tests', () => {
  const runs = (files: string[]) => ({ test: reaches(files, SKIP.test), render: reaches(files, SKIP.render) });
  assert.deepEqual(runs(['docs/decisions/hub.md', 'README.md', '.github/workflows/ci.yml']), { test: false, render: false });
  assert.deepEqual(runs(['skills/brief/SKILL.md']), { test: true, render: true }, 'skills are what the agent reads');
  assert.deepEqual(runs(['studio/features/online.tsx', 'hub/worker.ts', 'test/ops.test.ts']), { test: true, render: false });
  assert.deepEqual(runs(['web/src/ime.ts']), { test: true, render: true }, 'test/web-ime.test.ts loads it');
  assert.deepEqual(runs(['test/render.test.ts']), { test: true, render: true });
  assert.deepEqual(runs(['ops/render.ts']), { test: true, render: true });
  assert.deepEqual(runs(['examples/depth/moga.json']), { test: true, render: false }, 'no render test copies examples/depth');
  assert.deepEqual(runs(['examples/tobs/moga.json']), { test: true, render: true });
  assert.equal(reaches(null, SKIP.render), true, 'when git cannot say, everything runs');
});
