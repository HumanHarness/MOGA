import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { behind } from '../scripts/example-packages.ts';

test("the examples hold the engine library's components as they are now, so scene CI draws those", () => {
  assert.deepEqual(
    behind().map((b) => `${path.basename(b.project.dir)}: ${b.name}`),
    [],
    'run node scripts/example-packages.ts, then scene CI on the examples it names',
  );
});
