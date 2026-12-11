// The memory MOGA's drawing may take (ops/memory.ts): a person's cap, else half the machine's, and how many pages that allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memory-'));
const { availableGiB, memoryCap, memoryState, pagesFor, roomFor, setMemoryCap, stageFrameBytes } = await import('../ops/memory.ts');
const { createContext } = await import('../ops/context.ts');
const { createStageHandler, listen } = await import('../ops/stage-server.ts');
const { tmpProject } = await import('./helpers.ts');

test('pages fit the budget past the Studio’s share and the engine’s, at least one, at most what is wanted', () => {
  assert.equal(pagesFor(3, 'page', 2), 1);
  assert.equal(pagesFor(3, 'page', 2.7), 2);
  assert.equal(pagesFor(3, 'page', 4), 3);
  assert.equal(pagesFor(2, 'stage', 2), 1);
  assert.equal(pagesFor(2, 'stage', 4), 2);
  assert.equal(pagesFor(4, 'stage', 8), 4);
});

test('a job’s first page never waits for memory; the others wait at most as long as they are told', async () => {
  const t = Date.now();
  await roomFor(0);
  await roomFor(1, 600);
  assert.ok(Date.now() - t < 1500);
  if (process.platform === 'linux') assert.ok(availableGiB()! > 0);
});

test('the cap is kept in the MOGA home beside the other settings, and 0 hands it back to MOGA', () => {
  const file = path.join(process.env.MOGA_HOME!, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ folders: ['/x'] }));
  assert.equal(memoryCap(), 0);
  setMemoryCap(2);
  assert.equal(memoryCap(), 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { folders: ['/x'], memory: 2 });
  const s = memoryState();
  assert.equal(s.budget, 2);
  assert.equal(s.render_workers, 1);
  assert.equal(s.web_bake_stages, 1);
  setMemoryCap(0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { folders: ['/x'] });
  assert.equal(memoryState().budget, Math.round((os.totalmem() / 2 ** 31) * 10) / 10);
});

test('the stage holds an eighth of the budget of decoded preview frames, 128-512 MiB, and asks its server for it', async () => {
  const MiB = 2 ** 20;
  assert.equal(stageFrameBytes(8), 512 * MiB);
  assert.equal(stageFrameBytes(2), 256 * MiB);
  assert.equal(stageFrameBytes(0.5), 128 * MiB);
  const server = await listen(createStageHandler(createContext(tmpProject()).project), 0);
  try {
    const addr = server.address() as { port: number };
    const r = await fetch(`http://127.0.0.1:${addr.port}/memory`);
    assert.deepEqual(await r.json(), { frames: stageFrameBytes() });
  } finally {
    server.close();
  }
});
