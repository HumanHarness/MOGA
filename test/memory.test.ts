// The memory MOGA's drawing may take (ops/memory.ts): a person's cap, else half the machine's.
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memory-'));
const { memoryCap, memoryState, setMemoryCap } = await import('../ops/memory.ts');
const { setVideoMemoryCap, videoMemoryState } = await import('../ops/video-memory.ts');

test('the cap is kept in the MOGA home beside the other settings, and 0 hands it back to MOGA', () => {
  const file = path.join(process.env.MOGA_HOME!, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ folders: ['/x'] }));
  assert.equal(memoryCap(), 0);
  setMemoryCap(2);
  assert.equal(memoryCap(), 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { folders: ['/x'], memory: 2 });
  const s = memoryState();
  assert.equal(s.budget, 2);
  setMemoryCap(0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { folders: ['/x'] });
  assert.equal(memoryState().budget, Math.round((os.totalmem() / 2 ** 31) * 10) / 10);
});

test('the GPU limit is kept beside the cap, and what MOGA uses of the GPU is every live process on it together', () => {
  setMemoryCap(4);
  setVideoMemoryCap(6);
  assert.deepEqual([memoryCap(), videoMemoryState()], [4, { cap: 6 }], 'nothing draws: only the limit');

  const dir = path.join(process.env.MOGA_HOME!, 'memory', 'gpu');
  fs.mkdirSync(dir, { recursive: true });
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const GIB = 2 ** 30;
  const say = (pid: number, card: string, used: number, kept: number) =>
    fs.writeFileSync(path.join(dir, `${pid}.json`), JSON.stringify({ card, total: 24 * GIB, used: used * GIB, kept: kept * GIB }));
  say(process.pid, 'a', 2, 0.5);
  say(process.ppid, 'a', 1, 0.5);
  say(gone, 'a', 8, 8);
  assert.deepEqual(videoMemoryState(), { cap: 6, total: 24, in_use: 3, spare: 1 });
  setVideoMemoryCap(0);
  assert.equal(videoMemoryState().cap, 0);
  assert.equal(memoryCap(), 4);
  setMemoryCap(0);
});
