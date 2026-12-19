// test/home.ts gives each test file a temp folder of its own, on every system: Node reads TMPDIR on a Mac and Linux and
// TEMP on Windows.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const own = (dir: string) => {
  const rel = path.relative(fs.realpathSync(process.env.MOGA_TEST_TMPROOT!), fs.realpathSync(dir));
  return /^moga-t-[^\\/]+$/.test(rel);
};

test('the temp folder of a test file is its own', () => {
  assert.ok(own(os.tmpdir()), os.tmpdir());
});

test('what a test starts uses the same temp folder', () => {
  const child = execFileSync(process.execPath, ['-p', 'os.tmpdir()'], { encoding: 'utf8' }).trim();
  assert.equal(fs.realpathSync(child), fs.realpathSync(os.tmpdir()));
});
