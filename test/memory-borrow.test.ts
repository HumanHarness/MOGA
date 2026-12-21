import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

// Pause after the real directory snapshot, before either process can publish a holding.
const worker = `
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { holdMemory, holdPages, poolState } from './ops/memory-lease.ts';
import { startFfmpeg } from './ops/ffmpeg.ts';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { forgetOthers } from './ops/memory-ledger.ts';
const read = fs.readdirSync;
let release;
for await (const op of createInterface({input: process.stdin})) {
  if (op === 'pause' || op === 'media' || op === 'published') {
    forgetOthers();
    fs.readdirSync = function(dir, ...args) {
      const names = read(dir, ...args);
      if (path.basename(dir) === 'memory' && (op !== 'published' || names.some(name => name.startsWith(process.pid + '.') && name.endsWith('.claim')))) {
        fs.readdirSync = read;
        console.log('read');
        const gate = path.join(process.env.MOGA_HOME, String(process.pid));
        const end = Date.now() + 10000;
        while (!fs.existsSync(gate)) {
          if (Date.now() > end) throw Error('barrier timeout');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
        }
      }
      return names;
    };
  }
  if (op === 'release') { await release?.(); await release?.(); release = undefined; }
  else if (op === 'media' || op === 'probe') {
    try {
      const child = startFfmpeg('ffprobe', () => spawn(process.execPath, ['-e', 'process.stdin.resume()'], { windowsHide: true }));
      const closed = once(child, 'close');
      release = async () => { child.stdin.end(); await closed; };
    } catch (error) {
      if (!/Not enough memory/.test(error.message)) throw error;
    }
  }
  else if (op === 'pages') {
    try { release = holdPages('page', 2).release; }
    catch (error) { if (error.code!=='media/memory') throw error; }
  }
  else if (op === 'now') release = holdMemory(0.0625, { class: 'now' });
  else if (op !== 'status' && !release) release = holdMemory(0.0625);
  console.log(JSON.stringify({ granted: !!release, held: poolState().held }));
}
`;

function borrower(home: string) {
  const p = spawn(process.execPath, ['--max-old-space-size=96', '--input-type=module', '-e', worker], {
    windowsHide: true,
    env: { ...process.env, MOGA_HOME: home, MOGA_FILE_MANAGER: 'off' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const closed = once(p, 'close');
  const lines = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  const next = async () => {
    const line = await lines.next();
    assert.ok(!line.done);
    return line.value;
  };
  return {
    pid: p.pid!,
    async pause(at = 'pause') {
      fs.rmSync(path.join(home, String(p.pid)), { force: true });
      p.stdin.write(at + '\n');
      assert.equal(await next(), 'read');
    },
    async run(op: string): Promise<{ granted: boolean; held: number }> {
      if (op === 'resume') fs.writeFileSync(path.join(home, String(p.pid)), '');
      else p.stdin.write(op + '\n');
      return JSON.parse(await next());
    },
    async stop() {
      p.kill('SIGKILL');
      await closed;
    },
  };
}

test('two borrowers read the last 64 MiB before either takes it (seed 2102)', { timeout: 30000 }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'borrow-'));
  const dir = path.join(home, 'memory');
  fs.mkdirSync(dir);
  const cap = (mib: number) => fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ memory: 1.5 + mib / 1024 }));
  cap(64);
  const a = borrower(home);
  const b = borrower(home);
  try {
    await Promise.all([a.pause(), b.pause()]);
    assert.equal((await b.run('resume')).granted, true);
    assert.equal((await a.run('resume')).granted, false);
    cap(0);
    assert.equal((await b.run('status')).granted, true);
    assert.equal((await a.run('take')).granted, false);
    assert.equal((await a.run('now')).granted, true);
    await a.run('release');
    assert.deepEqual(await a.run('pages'), { granted: true, held: 1 });
    await a.run('release');
    await b.run('release');
    cap(64);
    // The smallest media claim is 102 MiB. With 64 left only the ordinary borrower fits.
    for (const [room, mediaFirst] of [
      [64, true],
      [102, false],
      [102, true],
    ] as const) {
      cap(room);
      await Promise.all([a.pause(), b.pause('media')]);
      const wins = mediaFirst && room >= 102;
      const first = mediaFirst ? b : a;
      const second = mediaFirst ? a : b;
      assert.equal((await first.run('resume')).granted, mediaFirst ? wins : true);
      assert.equal((await second.run('resume')).granted, mediaFirst ? !wins : false);
      assert.equal(fs.readdirSync(dir).filter((name) => name.endsWith('.claim')).length, 1);
      await Promise.all([a.run('release'), b.run('release')]);
      assert.deepEqual(fs.readdirSync(dir), []);
    }
    // A live probe's claim and report must leave exactly 64 MiB, even across processes.
    cap(166);
    assert.equal((await b.run('probe')).granted, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, b.pid + '.json'), 'utf8')).mib, 102);
    assert.equal((await a.run('take')).granted, true);
    await Promise.all([a.run('release'), b.run('release')]);
    assert.deepEqual(fs.readdirSync(dir), []);
    cap(64);
    // The old JSON alone still takes room, even with a warm display cache.
    const legacy = path.join(dir, process.pid + '.json');
    fs.writeFileSync(legacy, JSON.stringify({ pid: process.pid, what: 'node', at: Date.now(), mib: 64 }));
    assert.equal((await a.run('take')).granted, false);
    cap(102);
    assert.equal((await b.run('probe')).granted, false);
    fs.rmSync(legacy);
    cap(64);
    // A new incarnation of the same PID can discard only the previous owner's file.
    const old = path.join(dir, a.pid + '.64.' + crypto.randomUUID() + '.claim');
    fs.writeFileSync(old, '');
    fs.utimesSync(old, 1, 1);
    assert.equal((await a.run('take')).granted, true);
    assert.equal(fs.existsSync(old), false);
    assert.equal((await b.run('take')).granted, false);
    await a.run('release');
    // B observes A and withdraws before A reads again. Both of A's snapshots
    // contain just A, so it can proceed. B cannot reclaim a slow, live A's share.
    await a.pause('published');
    await b.pause('published');
    assert.equal((await b.run('resume')).granted, false);
    assert.equal((await a.run('resume')).granted, true);
    assert.equal((await b.run('take')).granted, false);
    await a.run('release');
    assert.equal((await b.run('take')).granted, true);
    await b.run('release');
    assert.deepEqual(fs.readdirSync(dir), []);
    // Reverse validation order so both snapshots change. Progress requires a retry.
    await a.pause('published');
    await b.pause('published');
    assert.equal((await a.run('resume')).granted, false); // B appeared during A's scan
    assert.equal((await b.run('resume')).granted, false); // A withdrew during B's scan
    assert.equal((await a.run('take')).granted, true);
    await a.run('release');
    assert.deepEqual(fs.readdirSync(dir), []);

    // Remove only the compatibility report. The outstanding page claims still cover both pages.
    cap(973 + 205);
    assert.deepEqual(await a.run('pages'), { granted: true, held: 1.2 });
    fs.rmSync(path.join(dir, a.pid + '.json'));
    assert.equal((await b.run('take')).granted, false);
    await a.run('release');
    assert.deepEqual(fs.readdirSync(dir), []);
    cap(64);

    let seed = 2102;
    const pick = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
    const actions = ['take', 'release', 'shrink', 'grow', 'status'] as const;
    const seen = new Set<string>();
    const live = new Set<number>();
    let budget = 64;
    for (let step = 0; step < 80; step++) {
      const op = actions[pick(actions.length)];
      seen.add(op);
      const peer = pick(2) ? a : b;
      if (op === 'shrink' || op === 'grow') {
        budget = op === 'shrink' ? 64 : 128;
        cap(budget);
      }
      if (op === 'release') live.delete(peer.pid);
      if (op === 'take' && 64 * (live.size + 1) <= budget) live.add(peer.pid);
      const reply = await peer.run(op === 'grow' || op === 'shrink' ? 'status' : op);
      assert.equal(reply.granted, live.has(peer.pid), step + ' ' + op);
      assert.equal(fs.readdirSync(dir).filter((name) => name.endsWith('.claim')).length, live.size);
    }
    assert.deepEqual(seen, new Set(actions));
    await Promise.all([a.run('release'), b.run('release')]);
    assert.deepEqual(fs.readdirSync(dir), []);
    cap(64);
    assert.equal((await b.run('take')).granted, true);
    await b.stop();
    assert.equal((await a.run('take')).granted, true);
    await a.run('release');
    assert.deepEqual(fs.readdirSync(dir), []);
    await a.pause('published');
    assert.equal(fs.readdirSync(dir).length, 1);
    await a.stop();
    const replacement = borrower(home);
    try {
      assert.equal((await replacement.run('take')).granted, true);
      await replacement.run('release');
      assert.deepEqual(fs.readdirSync(dir), []);
    } finally {
      await replacement.stop();
    }
  } finally {
    await Promise.all([a.stop(), b.stop()]);
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a real native session and Node contend for the last 64 MiB and recover after exit', { timeout: 60000 }, async (t) => {
  const { engineBinary } = await import('../ops/engine-render.ts');
  const bin = engineBinary();
  if (!fs.existsSync(bin)) return t.skip('build moga-gpu for mixed admission');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'native-borrow-'));
  const dir = path.join(home, 'memory');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ memory: 1.5625 }));
  const peer = borrower(home);
  const start = () => {
    const p = spawn(bin, ['--serve', '--memory-budget', String(64 * 2 ** 20), String(1536 * 2 ** 20)], {
      windowsHide: true,
      env: { ...process.env, MOGA_HOME: home, MOGA_FILE_MANAGER: 'off' },
      stdio: ['pipe', 'ignore', 'inherit'],
    });
    const closed = once(p, 'close');
    const granted = () => fs.readdirSync(dir).some((n) => n.startsWith(p.pid + '.64.e-'));
    const wait = async (check: () => boolean) => {
      const end = Date.now() + 15000;
      while (!check()) {
        assert.ok(p.exitCode === null && Date.now() < end, 'native memory report or claim did not arrive');
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    t.after(async () => {
      if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL');
      await closed;
    });
    return { p, closed, granted, wait, ready: () => wait(() => fs.existsSync(path.join(dir, p.pid + '.json'))) };
  };
  t.after(async () => {
    await peer.stop();
    fs.rmSync(home, { recursive: true, force: true });
  });
  // Pause Node after its balance check. The native claim must be visible even without a usage report.
  await peer.pause();
  const first = start();
  await first.ready();
  assert.ok(first.granted());
  assert.equal((await peer.run('resume')).granted, false);
  first.p.stdin.end();
  assert.equal((await first.closed)[0], 0);
  assert.deepEqual(fs.readdirSync(dir), []);
  // Reverse the winner. The engine retries after a release and its immutable claim survives a crash.
  assert.equal((await peer.run('take')).granted, true);
  const second = start();
  await second.ready();
  assert.equal(second.granted(), false);
  await peer.run('release');
  await second.wait(second.granted);
  second.p.kill('SIGKILL');
  await second.closed;
  assert.equal((await peer.run('take')).granted, true);
  await peer.run('release');
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('one emergency page across processes, including a stale owner, crash and replacement', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-page-'));
  const dir = path.join(home, 'memory');
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ memory: 1.5 }));
  const peers = [borrower(home), borrower(home)];
  try {
    const results = await Promise.all(peers.map((p) => p.run('pages')));
    assert.ok(results.filter((x) => x.granted).length <= 1);
    const i = results[1].granted ? 1 : 0;
    const owner = peers[i]!,
      other = peers[1 - i]!;
    if (!results[i]!.granted) assert.ok((await owner.run('pages')).granted);
    fs.utimesSync(path.join(dir, owner.pid + '.json'), 1, 1);
    assert.equal((await other.run('pages')).granted, false);
    await owner.stop();
    assert.ok((await other.run('pages')).granted);
    await other.run('release');
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    await Promise.all(peers.map((p) => p.stop()));
    fs.rmSync(home, { recursive: true, force: true });
  }
});
