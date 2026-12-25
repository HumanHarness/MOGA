// A full preview cache makes room when another process asks (docs/decisions/resources.md#window-grant). The window here is a
// stand-in that keeps the rules of engine/src/memory/device/admission.rs, whose own tests hold it to them.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Effect } from 'effect';
import { ffmpeg, runFfmpeg } from '../ops/ffmpeg.ts';
import { holdMemory, leasePages, poolState } from '../ops/memory-lease.ts';
import { reservedMiB } from '../ops/memory-ledger.ts';
import { setMemoryCap, UI_GIB } from '../ops/memory.ts';
import { holdPlace } from '../ops/proxy-jobs.ts';
import { encoderR } from '../ops/render-encoder.ts';
import { home } from '../ops/projects.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-want-'));
const ledger = () => path.join(home(), 'memory');
const names = (end: string) => (fs.existsSync(ledger()) ? fs.readdirSync(ledger()).filter((n) => n.endsWith(end)) : []);
const mib = (n: string) => Number(n.split('.')[1]);
/** An ffmpeg that runs for `s` seconds. */
const silence = (s: number) => ['-re', '-f', 'lavfi', '-i', 'anullsrc', '-t', String(s), '-f', 'null', '-'];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ms: number, done: () => boolean) {
  const end = performance.now() + ms;
  while (!done()) {
    assert.ok(performance.now() < end, what);
    await wait(10);
  }
}

// It holds `pool` MiB in grants of 256, all for later, less what the others hold; and while one of them waits, and
// `linger` ms after, the landing room as well.
const windowCode = `
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(process.env.MOGA_HOME, 'memory');
fs.mkdirSync(dir, { recursive: true });
let [pool, linger] = process.argv.slice(1).map(Number);
process.on('message', (n) => { pool = n; });
const live = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const mine = [];
let asked = -Infinity, serial = 0;
const add = (n) => {
  const file = path.join(dir, process.pid + '.' + n + '.a-1-' + (serial++).toString(16) + '.claim');
  fs.writeFileSync(file, '', { flag: 'wx' });
  mine.push({ file, n });
};
const drop = () => fs.rmSync(mine.pop().file, { force: true });
const total = () => mine.reduce((n, c) => n + c.n, 0);
const target = () => {
  const names = fs.readdirSync(dir).filter((n) => {
    if (n.startsWith(process.pid + '.')) return false;
    if (live(parseInt(n))) return true;
    fs.rmSync(path.join(dir, n), { force: true });
    return false;
  });
  if (names.some((n) => n.endsWith('.want'))) asked = performance.now();
  const others = names.filter((n) => n.endsWith('.claim')).reduce((n, x) => n + Number(x.split('.')[1]), 0);
  const left = Math.max(0, pool - others);
  return performance.now() - asked < linger ? Math.min(left, Math.max(1536, left - Math.min(2048, pool / 4))) : left;
};
setInterval(() => {
  const to = target();
  while (total() > to) drop();
  if (total() < to) {
    const had = mine.length;
    while (total() < to) add(Math.min(256, to - total()));
    if (total() > target()) while (mine.length > had) drop();
  }
  const text = JSON.stringify({ pid: process.pid, mib: total(), later: total(), what: 'window', at: Date.now(), covered: mine.map((c) => path.basename(c.file)) });
  fs.writeFileSync(path.join(dir, process.pid + '.part'), text);
  // Windows refuses while another process reads it: said again at the next look, as the engine does
  try { fs.renameSync(path.join(dir, process.pid + '.part'), path.join(dir, process.pid + '.json')); } catch {}
}, 100);
`;

async function preview(t: TestContext, pool: number, linger = 500) {
  setMemoryCap(pool / 1024);
  const p = spawn(process.execPath, ['--input-type=module', '-e', windowCode, String(pool), String(linger)], {
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    windowsHide: true,
    env: { ...process.env, MOGA_HOME: home() },
  });
  const closed = once(p, 'close');
  t.after(async () => {
    p.kill('SIGKILL');
    await closed;
    setMemoryCap(0);
  });
  const granted = () =>
    names('.claim')
      .filter((n) => n.startsWith(`${p.pid}.`))
      .reduce((n, x) => n + mib(x), 0);
  await until('the preview never filled', 10000, () => granted() === pool);
  return { p, granted };
}

test('each kind of work starts soon beside a full preview cache, which then fills again', { timeout: 90000 }, async (t) => {
  const { granted } = await preview(t, 8192);
  const full = () => until(`the cache stayed at ${granted()} MiB`, 8000, () => granted() === 8192 && names('.want').length === 0);
  const soon = async (what: string, run: () => Promise<unknown>) => {
    await full();
    const at = performance.now();
    await run();
    const took = performance.now() - at;
    t.diagnostic(`${what}: ${took.toFixed(0)} ms`);
    assert.ok(took < 2000, `${what} waited ${took.toFixed(0)} ms`);
  };
  // the first has the place past the pool, the second needs the room
  await soon('two ffmpeg', async () => {
    const long = runFfmpeg(ffmpeg(), silence(2.5));
    await runFfmpeg(ffmpeg(), silence(0.01));
    void long.catch(() => {});
    t.after(() => long);
  });
  await soon('three pages', () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          assert.equal(yield* leasePages('page', 3), 3);
        }),
      ),
    ),
  );
  await soon('a Chromium export', () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* encoderR(path.join(dir, 'x.mp4'), 30, true, undefined, { size: { w: 320, h: 180 }, workers: 3 });
          assert.equal(e.pages.n, 3);
        }),
      ),
    ),
  );
  await soon('a proxy', async () => (await holdPlace({ gib: 0.5, signal: new AbortController().signal }))());
  await soon('a borrower that asks again by itself', async () => {
    let release: (() => void) | undefined;
    while (!(release = holdMemory(0.1))) await wait(250);
    release();
  });
  await full();
  assert.equal(poolState().held, 0);
  assert.equal(reservedMiB(), 0);
});

test('a preview seen while it is giving its frames back is still asked for the rest', async (t) => {
  await preview(t, 8192);
  // While it is asked, the account changes under each of the first readings: the second listing of each lacks a claim.
  const list = fs.readdirSync as (dir: fs.PathLike) => string[];
  let torn = 3;
  let again = false;
  t.mock.method(fs, 'readdirSync', (at: fs.PathLike) => {
    const all = list(at);
    if (!torn || String(at) !== ledger() || !all.some((n) => n.endsWith('.want'))) return all;
    again = !again;
    if (again) return all;
    torn--;
    const last = all.findLastIndex((n) => n.endsWith('.claim'));
    return all.filter((_, i) => i !== last);
  });
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        assert.equal(yield* leasePages('page', 3), 3);
      }),
    ),
  );
  assert.equal(torn, 0);
});

test('work kept only in case, and work with a place of its own, ask nothing of the preview', async (t) => {
  const { granted } = await preview(t, 8192);
  assert.equal(holdMemory(0.5, { class: 'later', ask: false }), undefined);
  assert.equal(holdMemory(0.001, { class: 'upkeep' }), undefined);
  const one = runFfmpeg(ffmpeg(), silence(0.6));
  await wait(300);
  assert.deepEqual(names('.want'), []);
  // it gives up only what the ffmpeg holds
  assert.ok(granted() >= 8192 - 512, `${granted()} MiB`);
  await one;
});

test('one more reader of a transcription asks nothing of the preview while it waits', async (t) => {
  const { granted } = await preview(t, 8192);
  const stop = new AbortController();
  const more = holdPlace({ gib: 1.1, class: 'extra', signal: stop.signal }).catch(() => undefined);
  t.after(() => {
    stop.abort();
    return more;
  });
  // it looks again every second
  for (let i = 0; i < 25; i++) {
    await wait(100);
    assert.deepEqual(names('.want'), []);
  }
  assert.equal(granted(), 8192);
});

test('work that asks for nothing takes nothing of a preview that looks while the account is read', async (t) => {
  const { granted } = await preview(t, 8192);
  const list = fs.readdirSync as (dir: fs.PathLike) => string[];
  let looks = 0;
  t.mock.method(fs, 'readdirSync', (at: fs.PathLike) => {
    // a claim of this process is out: the preview looks twice before the account is read
    if (String(at) === ledger() && list(at).some((n) => n.startsWith(`${process.pid}.`) && n.endsWith('.claim'))) {
      looks++;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
    return list(at);
  });
  assert.equal(holdMemory(1.1, { class: 'later', ask: false }), undefined);
  assert.equal(holdMemory(1.1, { class: 'upkeep' }), undefined);
  assert.equal(looks, 0);
  assert.equal(granted(), 8192);
});

const workerCode = `
import { holdMemory, holdPagesSoon } from './ops/memory-lease.ts';
import { ffmpeg, runFfmpeg } from './ops/ffmpeg.ts';
import { setMemoryCap } from './ops/memory.ts';
let release, stop;
process.on('message', async ({ op, n }) => {
  if (op === 'cap') return setMemoryCap(n);
  if (op === 'stop') { stop?.abort(new Error('stopped')); release?.(); release = undefined; return; }
  if (op === 'probe') { process.send({ done: true }); return; }
  const at = performance.now();
  let took = true;
  try {
    if (op === 'page') { const l = await holdPagesSoon('page', 1); release = l.release; }
    else if (op === 'ffmpeg') { stop = new AbortController(); await runFfmpeg(ffmpeg(), ['-re', '-f', 'lavfi', '-i', 'anullsrc', '-t', '0.06', '-f', 'null', '-'], { signal: stop.signal }); }
    else { for (let i = 0; i < 40 && !(release = holdMemory(n)); i++) await new Promise((r) => setTimeout(r, 100)); took = !!release; }
  } catch (e) { if (e.message !== 'stopped') took = false; }
  process.send({ took, ms: performance.now() - at });
});
process.send({ ready: true });
`;

test('seed 2358: requests, withdrawals, deaths and budgets in any order', { timeout: 120000 }, async (t) => {
  let seed = 2358;
  const pick = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  let pool = 8192;
  const { p: preview_, granted } = await preview(t, pool, 300);
  type Worker = { p: ChildProcess; busy?: Promise<{ took: boolean; ms: number }>; op?: string; stopped?: boolean; dead: Promise<unknown> };
  const start = async (): Promise<Worker> => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', workerCode], {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      windowsHide: true,
      env: { ...process.env, MOGA_HOME: home() },
    });
    const dead = once(p, 'close');
    await once(p, 'message');
    p.send({ op: 'cap', n: pool / 1024 });
    return { p, dead };
  };
  const workers = await Promise.all([start(), start(), start()]);
  t.after(() => Promise.all(workers.map((w) => (w.p.kill('SIGKILL'), w.dead))));
  let worst = 0;
  let deaths = 0;
  const settle = async (w: Worker) => {
    if (!w.busy) return;
    const r = await Promise.race([w.busy, w.dead.then(() => undefined)]);
    if (r) {
      // room for one of each was there all along: nobody waits themselves out
      assert.ok(r.took, `${w.op} went without for ${r.ms.toFixed(0)} ms`);
      worst = Math.max(worst, r.ms);
    }
    w.busy = undefined;
  };
  for (let round = 0; round < 40; round++) {
    for (const [i, w] of workers.entries()) {
      const what = pick(8);
      if (what === 0) {
        // killed at any moment, waiting or holding
        await wait(pick(80));
        w.p.kill('SIGKILL');
        await w.dead;
        workers[i] = await start();
        deaths++;
        continue;
      }
      w.op = ['page', 'ffmpeg', 'hold'][pick(3)]!;
      w.busy = once(w.p, 'message').then(([m]) => m as { took: boolean; ms: number });
      w.p.send({ op: w.op, n: 0.25 + pick(3) / 4 });
      if (what === 1) {
        await wait(pick(60));
        if (w.op === 'ffmpeg') w.p.send({ op: 'stop' });
      }
    }
    if (pick(4) === 0) {
      pool = [6144, 8192, 10240][pick(3)]!;
      setMemoryCap(pool / 1024);
      preview_.send(pool);
      for (const w of workers) w.p.send({ op: 'cap', n: pool / 1024 });
    }
    for (const w of workers) await settle(w);
    // at rest, what is granted from the pool fits in it: no two were let through on the same room
    const inPool = () =>
      names('.claim')
        .filter((n) => !/^[bcdf]-/.test(n.split('.')[2]!))
        .reduce((n, x) => n + mib(x), 0);
    await until(`${inPool()} MiB granted of ${pool}`, 3000, () => inPool() <= pool);
    for (const w of workers) w.p.send({ op: 'stop' });
  }
  t.diagnostic(`${deaths} deaths, the longest wait ${worst.toFixed(0)} ms`);
  assert.ok(deaths > 5);
  await until(`${names('.want')} ${names('.claim')} left`, 10000, () => granted() === pool && names('.want').length === 0);
  assert.ok(names('.claim').every((n) => n.startsWith(`${preview_.pid}.`)));
  assert.equal(UI_GIB, 1.5);
});
