// The device's cores as heavy work shares them (ops/cores.ts, #2103): a job runs on at most its share, so a second job
// started later still finds its share free, and what another MOGA process on the device runs on counts too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { home } from '../ops/projects.ts';
import { freeCores, heldCores, holdCores, keptCores, shareOf } from '../ops/cores.ts';
import { forgetOthers } from '../ops/memory-ledger.ts';

test('an eighth of the cores, at least two, stays with drawing; the rest is split over the two places', () => {
  assert.equal(keptCores(16), 2);
  assert.equal(shareOf(16), 7); // BEAR-PC: an encoder on 7 and a transcription on 4 leave the drawing its 2
  assert.equal(shareOf(8), 3);
  assert.equal(shareOf(32), 14);
  assert.equal(shareOf(2), 1); // never none
});

test('a job takes at most its share and what is left; the next takes what the first left; each gives back once', () => {
  const encoder = holdCores(100, 16);
  assert.equal(encoder.n, 7);
  const speech = holdCores(4, 16);
  assert.equal(speech.n, 4);
  const third = holdCores(7, 16); // 16 - 2 kept - 11 held: 3 left
  assert.equal(third.n, 3);
  const fourth = holdCores(7, 16); // nothing left, but every job goes on with one
  assert.equal(fourth.n, 1);
  for (const h of [encoder, speech, third, fourth]) {
    h.release();
    h.release();
  }
  assert.equal(heldCores(), 0);
});

test("what another MOGA process's heavy work runs on is not free here", async () => {
  const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'ignore' });
  try {
    const dir = path.join(home(), 'memory');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${p.pid}.json`), JSON.stringify({ pid: p.pid, mib: 0, cores: 7, what: 'node', at: Date.now() }));
    forgetOthers();
    const h = holdCores(7, 16); // 16 - 2 kept - 7 there: 7 left
    assert.equal(h.n, 7);
    const next = holdCores(7, 16);
    assert.equal(next.n, 1);
    h.release();
    next.release();
  } finally {
    p.kill();
  }
});

test('what is free is what is neither kept nor held', () => {
  const n = 16;
  const before = freeCores(n);
  const h = holdCores(7, n);
  assert.equal(freeCores(n), before - 7);
  h.release();
  assert.equal(freeCores(n), before);
});
