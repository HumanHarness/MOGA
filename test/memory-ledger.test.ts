// One memory budget for the device (ops/memory-ledger.ts, #2102): each MOGA process says what it holds in the MOGA home,
// and a process's pool is the budget less what the others hold, so two processes never each count on all of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { engineMemoryArgs } from '../ops/engine-render.ts';
import { home } from '../ops/projects.ts';
import { countedMiB, forgetOthers, others, othersMiB, STALE_MS } from '../ops/memory-ledger.ts';
import { holdPages, memoryInUse, poolState } from '../ops/memory-lease.ts';

const BUDGET = 1.5 + 2; // a 2 GiB pool: 1.5 GiB stays with the Studio
const dir = () => path.join(home(), 'memory');
const write = (pid: number, mib: number, at = Date.now()) => {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(path.join(dir(), `${pid}.json`), JSON.stringify({ pid, mib, what: 'node', at }));
};
/** Another live process, for as long as the test needs one. */
const another = () => {
  const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'ignore' });
  const closed = once(p, 'close');
  return {
    pid: p.pid!,
    stop: async () => {
      p.kill();
      await closed;
    },
  };
};

test('what this process holds is written for the others, and removed once it gives it back', () => {
  const a = holdPages('page', 2, BUDGET);
  const mine = JSON.parse(fs.readFileSync(path.join(dir(), `${process.pid}.json`), 'utf8'));
  assert.equal(mine.mib, Math.round(0.95 * 1024) + Math.round(0.2 * 1024));
  a.release();
  assert.equal(fs.existsSync(path.join(dir(), `${process.pid}.json`)), false);
});

test("another process's holding shrinks this process's pool, and stale live owners still constrain admission", async () => {
  const b = another();
  try {
    write(b.pid, 1024);
    forgetOthers();
    assert.equal(othersMiB(), 1024);
    // 2 GiB less the other's 1: room for the first page (0.95) and none after it
    const a = holdPages('page', 5, BUDGET);
    assert.equal(a.n, 1);
    assert.equal(poolState().others, 1);
    a.release();
    write(b.pid, 1024, Date.now() - STALE_MS - 1);
    assert.deepEqual(others(), []);
    const stale = holdPages('page', 5, BUDGET);
    assert.equal(stale.n, 1);
    stale.release();
  } finally {
    await b.stop();
  }
  // a pid no process has: its file goes
  write(2 ** 22 + 7, 512);
  assert.deepEqual(others(), []);
  assert.equal(fs.existsSync(path.join(dir(), `${2 ** 22 + 7}.json`)), false);
  forgetOthers();
  const a = holdPages('page', 5, BUDGET);
  assert.equal(a.n, 5);
  a.release();
});

test('a request of a process that died goes, and a live one stays', async () => {
  const b = another();
  fs.mkdirSync(dir(), { recursive: true });
  const live = path.join(dir(), `${b.pid}.want`);
  try {
    fs.writeFileSync(live, '');
    forgetOthers();
    others();
    assert.ok(fs.existsSync(live));
  } finally {
    await b.stop();
  }
  forgetOthers();
  others();
  assert.equal(fs.existsSync(live), false);
});

test("a file an engine was still writing as it died goes, and a live one's stays and counts for nothing", async () => {
  const b = another();
  fs.mkdirSync(dir(), { recursive: true });
  const part = path.join(dir(), `${b.pid}.json.part`);
  try {
    fs.writeFileSync(part, JSON.stringify({ pid: b.pid, mib: 512, what: 'engine', at: Date.now() }));
    forgetOthers();
    assert.deepEqual(others(), []);
    assert.ok(fs.existsSync(part));
  } finally {
    await b.stop();
  }
  forgetOthers();
  others();
  assert.equal(fs.existsSync(part), false);
});

test("the Studio's window counts only past what every pool keeps for it, and nobody's later holding counts", () => {
  const at = Date.now();
  const h = (what: string, mib: number, later?: number) => ({ pid: 1, mib, what, at, ...(later === undefined ? {} : { later }) });
  // 1.5 GiB stays with the window: a preview holding 1 GiB takes nothing more from a pool, one holding 2.5 GiB 1 GiB
  assert.equal(countedMiB([h('window', 1024)]), 0);
  assert.equal(countedMiB([h('window', 2560)]), 1024);
  // its frame cache filling for later (1 GiB of it) gives way to a job: only the rest counts
  assert.equal(countedMiB([h('window', 2560, 1024)]), 0);
  // another Node process counts whole, less what it holds for later
  assert.equal(countedMiB([h('node', 500), h('node', 300, 100), h('window', 2048)]), 500 + 200 + 512);
});

test('what every process holds is told by what it is for, and gone once the process is', async () => {
  const [window, engine, mcp] = [another(), another(), another()];
  const say = (pid: number, what: string, gib: number, later = 0) =>
    fs.writeFileSync(path.join(dir(), `${pid}.json`), JSON.stringify({ pid, what, mib: gib * 1024, later: later * 1024, at: Date.now() }));
  fs.mkdirSync(dir(), { recursive: true });
  const before = memoryInUse();
  try {
    say(window.pid, 'window', 2, 1.5);
    say(engine.pid, 'engine', 1);
    say(mcp.pid, 'node', 0.5);
    const now = memoryInUse();
    assert.deepEqual(now, { preview: 2, engines: 1, rest: before.rest + 0.5, spare: 1.5, total: before.rest + 3.5 });
  } finally {
    await Promise.all([window, engine, mcp].map((p) => p.stop()));
  }
  assert.deepEqual(memoryInUse(), before);
});

test('Node and engine agree on the remaining pool in MiB', () => {
  const cases = JSON.parse(fs.readFileSync(new URL('../engine/src/memory/holdings.json', import.meta.url), 'utf8'));
  for (const { pool, all, left } of cases) assert.equal(Math.max(0, pool - countedMiB(all)), left);
});

test('Studio, export and two MCP servers share a small pool (seed 2102)', async () => {
  const roles = ['window', 'engine', 'node', 'node'];
  const children = roles.map(() => spawn(process.execPath, ['-e', 'process.stdin.resume()'], { windowsHide: true }));
  const exits = children.map((p) => new Promise<void>((resolve) => p.once('close', () => resolve())));
  const files = children.map((p) => path.join(dir(), p.pid + '.json'));
  let seed = 2102;
  const pick = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const firm = [0, 0, 0, 0];
  let pool = 64;
  const now = Date.now();
  fs.mkdirSync(dir(), { recursive: true });
  try {
    const publish = (i: number, mib: number, later = 0, at = now) => {
      fs.writeFileSync(files[i]!, JSON.stringify({ pid: children[i]!.pid, what: roles[i], mib, later, at }));
      firm[i] = now - at >= STALE_MS ? 0 : Math.max(0, mib - later - (i === 0 ? 1536 : 0));
    };
    forgetOthers();
    assert.equal(othersMiB(now), 0);
    for (let i = 0; i < 4; i++) publish(i, i === 0 ? 1552 : 16);
    assert.equal(countedMiB(others(now)), 64);
    assert.equal(othersMiB(now), 0);
    assert.equal(othersMiB(now + 1000), 64);
    for (let step = 0; step < 200; step++) {
      const i = pick(4);
      const action = ['enter', 'resize', 'later', 'leave', 'expire', 'budget', 'reuse'][pick(7)];
      const amount = pick(65) + (i === 0 ? 1536 : 0);
      switch (action) {
        case 'leave':
          fs.rmSync(files[i]!, { force: true });
          firm[i] = 0;
          break;
        case 'expire':
          publish(i, amount, 0, now - STALE_MS);
          break;
        case 'reuse':
          publish(i, amount, 0, now - STALE_MS);
          assert.ok(!others(now).some((h) => h.pid === children[i]!.pid));
          publish(i, amount);
          break;
        case 'budget':
          pool = pick(65);
          break;
        case 'later':
          publish(i, amount, Math.min(amount, pick(33)));
          break;
        default:
          publish(i, amount);
      }
      const expected = firm.reduce((a, b) => a + b, 0);
      const actual = countedMiB(others(now));
      assert.equal(actual, expected, step + ' ' + action);
      assert.equal(Math.max(0, Number(engineMemoryArgs(1.5 + pool / 1024)[1]) / 2 ** 20 - actual), Math.max(0, pool - expected));
    }
    publish(1, 32);
    children[1]!.kill('SIGKILL');
    await exits[1];
    assert.ok(!others(now).some((h) => h.pid === children[1]!.pid));
    assert.ok(!fs.existsSync(files[1]!));
  } finally {
    for (const p of children) p.stdin.end();
    await Promise.all(exits);
    assert.deepEqual(others(now), []);
    for (const file of files) assert.ok(!fs.existsSync(file));
    forgetOthers();
  }
});

test('an uncovered native frame and a fresh claim each take room, only identified coverage counts once', async () => {
  const { claimMiB } = await import('../ops/memory-ledger.ts');
  const child = another();
  const file = path.join(dir(), child.pid + '.json');
  const name = child.pid + '.64.e-abc-1.claim';
  fs.mkdirSync(dir(), { recursive: true });
  const holding = (covered: string[], uncovered: number) =>
    fs.writeFileSync(file, JSON.stringify({ pid: child.pid, what: 'engine', mib: 64, covered, uncovered, at: Date.now() - STALE_MS - 1 }));
  try {
    fs.writeFileSync(path.join(dir(), name), '');
    holding([], 0);
    assert.equal(claimMiB(64, 128), undefined);
    holding([name], 64);
    assert.equal(claimMiB(64, 128), undefined);
    holding([name], 0);
    const release = claimMiB(64, 128);
    assert.ok(release);
    release();
    fs.renameSync(path.join(dir(), name), path.join(dir(), child.pid + '.64.e-abc-2.claim'));
    assert.equal(claimMiB(64, 128), undefined);
    fs.writeFileSync(file, '{');
    assert.equal(claimMiB(64, 1024), undefined);
  } finally {
    await child.stop();
    for (const f of fs.readdirSync(dir())) if (f.startsWith(child.pid + '.')) fs.rmSync(path.join(dir(), f), { force: true });
  }
});

test('admission keeps inaccessible live owners and refuses a grant set that never settles, even at the same PID and amount', async (t) => {
  const { claimMiB } = await import('../ops/memory-ledger.ts');
  fs.mkdirSync(dir(), { recursive: true });
  const peer = another();
  const old = path.join(dir(), peer.pid + '.64.e-f-1.claim');
  const next = path.join(dir(), peer.pid + '.64.e-f-2.claim');
  fs.writeFileSync(old, '');
  const kill = process.kill.bind(process);
  const probe = t.mock.method(process, 'kill', (pid: number, signal?: NodeJS.Signals | number) => {
    if (pid === peer.pid && signal === 0) throw Object.assign(Error('access denied'), { code: 'EPERM' });
    return kill(pid, signal);
  });
  try {
    assert.equal(claimMiB(64, 64), undefined);
    assert.ok(fs.existsSync(old));
    const read = fs.readdirSync;
    const scan = t.mock.method(fs, 'readdirSync', (file: string) => {
      const list = read(file);
      if (file === dir()) {
        if (fs.existsSync(old)) fs.renameSync(old, next);
        else fs.renameSync(next, old);
      }
      return list;
    });
    assert.equal(claimMiB(64, 128), undefined);
    scan.mock.restore();
    const again = claimMiB(64, 128);
    assert.ok(again);
    again();
  } finally {
    probe.mock.restore();
    await peer.stop();
    for (const f of [old, next]) fs.rmSync(f, { force: true });
  }
});

test('two Node isolates with one PID hold separate grants and return only their own', async () => {
  const { Worker } = await import('node:worker_threads');
  const { claimMiB } = await import('../ops/memory-ledger.ts');
  const worker = new Worker(
    new URL(
      'data:text/javascript,' +
        encodeURIComponent(`
 import {parentPort} from "node:worker_threads";
 import {claimMiB} from "${new URL('../ops/memory-ledger.ts', import.meta.url).href}";
 const release=claimMiB(64,128);
 parentPort.postMessage(!!release);
 parentPort.once("message",()=>{release();parentPort.close()});
 `),
    ),
    { execArgv: [], env: { ...process.env, MOGA_HOME: home() } },
  );
  try {
    assert.deepEqual(await once(worker, 'message'), [true]);
    const mine = claimMiB(64, 64);
    assert.equal(mine, undefined);
    const grant = claimMiB(64, 128);
    assert.ok(grant);
    const ended = once(worker, 'exit');
    worker.postMessage('release');
    await ended;
    assert.equal(fs.readdirSync(dir()).filter((n) => n.endsWith('.claim')).length, 1);
    grant();
  } finally {
    await worker.terminate();
  }
});
