// The render engine as a client of a broker that runs: it is lent its budget and gives back what a job here wants
// (engine/src/memory/device/broker.rs; the book and the grants in any order: that file's own tests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startBroker } from '../ops/broker.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { home } from '../ops/home.ts';
import { holdMemorySoon } from '../ops/memory-lease.ts';
import { setMemoryCap, UI_GIB } from '../ops/memory.ts';

const skip = !fs.existsSync(engineBinary()) && 'moga-gpu is not built';
const GIB = 2 ** 30;

/** MiB the engine has claims for. */
function granted() {
  const dir = path.join(home(), 'memory');
  if (!fs.existsSync(dir)) return 0;
  return fs
    .readdirSync(dir)
    .map((n) => /^\d+\.(\d+)\.e-.*\.claim$/.exec(n)?.[1])
    .reduce((n, mib) => n + Number(mib ?? 0), 0);
}

async function until(what: string, holds: () => boolean) {
  const end = Date.now() + 20_000;
  while (!holds()) {
    assert.ok(Date.now() < end, `${what}: ${granted()} MiB`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('an engine asks the broker, and a job is lent what the engine does not use', { skip, timeout: 60_000 }, async (t) => {
  setMemoryCap(4);
  const broker = startBroker();
  t.after(() => broker.stop());
  const listens = setInterval(() => {}, 1000);
  await broker.up;
  clearInterval(listens);
  // started by another process than the serve's: the serve counts it as somebody's
  const run = `require('node:child_process').spawn(process.argv[1], process.argv.slice(2), { stdio: 'inherit' })`;
  const args = [engineBinary(), '--serve', '--memory-budget', String(4 * GIB), String(UI_GIB * GIB)];
  const other = spawn(process.execPath, ['-e', run, ...args], { stdio: ['pipe', 'ignore', 'inherit'] });
  t.after(() => void other.stdin.end());
  await until('the engine asks the broker', () => broker.clients() === 1);
  await until('it has its budget', () => granted() >= 128);
  const before = granted();
  const all = await holdMemorySoon(UI_GIB + 0.7);
  assert.ok(all, 'the job has the rest');
  await until('the engine keeps its least', () => granted() >= 128 && granted() <= before);
  all();
  // it ends, and nothing it held is counted
  other.stdin.end();
  await until('it is gone', () => granted() === 0 && broker.clients() === 0);
});
