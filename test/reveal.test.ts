// Showing a file in the file manager (ops/reveal.ts): the right command on each system, and none started under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { held, reveal, revealCommand } from '../ops/reveal.ts';

test('each system shows a file its own way', () => {
  assert.deepEqual(revealCommand('/a/b c.mp4', 'darwin'), ['open', ['-R', '/a/b c.mp4']]);
  assert.deepEqual(revealCommand('C:\\a\\b c.mp4', 'win32'), ['explorer.exe', ['/select,"C:\\a\\b c.mp4"']]);
  assert.deepEqual(revealCommand('/a/b c.mp4', 'linux'), ['xdg-open', ['/a']]);
});

test('tests never open a file manager window: the command is held, not started', () => {
  assert.equal(process.env.MOGA_FILE_MANAGER, 'off', 'test/home.ts keeps the file manager shut');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reveal-')), '样例 测试.mp4');
  fs.writeFileSync(f, 'x');
  const before = held.length;
  reveal(f);
  assert.equal(held.length, before + 1);
  assert.deepEqual(held.at(-1), revealCommand(f));
});

test('harnesses that start MOGA without test/home.ts keep the file manager shut too', () => {
  for (const f of ['scripts/check.ts', 'scripts/test-kiko.ts', 'scripts/ui-perf/studio.ts'])
    assert.match(fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8'), /MOGA_FILE_MANAGER/, f);
});
