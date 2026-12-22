// How live sync hears of writes with no folder watcher (ops/write-signal.ts, ops/live-sync.ts writes.watch): a change
// made under the project's lock says so when it ends, at once in this process and by one file's stamp in another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writes } from '../ops/live-sync.ts';
import { exclusiveDir } from '../ops/history.ts';
import { POLL_MS, WRITTEN } from '../ops/write-signal.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a change made under the lock is heard at once in this process, and from another process within a moment', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-signal-'));
  let heard = 0;
  const stop = writes.watch(dir, () => heard++);
  // this process: when the change ends, before anything else runs
  await exclusiveDir(dir, () => fs.writeFileSync(path.join(dir, 'moga.json'), '{}'));
  assert.equal(heard, 1);
  // another process (the CLI, an agent's MCP server): the stamp of history/written
  const r = spawnSync(
    process.execPath,
    ['-e', `import('${pathToFileURL(path.resolve('ops/history.ts'))}').then((h) => h.exclusiveDir(${JSON.stringify(dir)}, () => {}))`],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(dir, WRITTEN)));
  for (let k = 0; k < 20 && heard < 2; k++) await wait(POLL_MS / 2);
  assert.equal(heard, 2);
  // nothing more once stopped
  stop();
  await exclusiveDir(dir, () => {});
  await wait(POLL_MS * 2);
  assert.equal(heard, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a file this process writes beside and renames over (a conversation saved) is heard by its own path', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-signal-'));
  const heard: string[] = [];
  const stop = writes.watch(dir, (abs) => heard.push(path.relative(dir, abs)));
  const { writeFileAtomic } = await import('../ops/write-atomic.ts');
  fs.mkdirSync(path.join(dir, 'chats'));
  writeFileAtomic(path.join(dir, 'chats/c1.json'), '{}');
  assert.ok(heard.includes(path.join('chats', 'c1.json')));
  stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
