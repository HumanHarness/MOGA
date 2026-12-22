import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { reserveCache, volumeUsage } from '../ops/volume-cache.ts';
import { MIB } from '../ops/disk-budget.ts';
import { frameCache, sweepFolder } from '../ops/cache-store.ts';

test('a killed writer lends back only the bytes not already on disk', { timeout: 20000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volume-'));
  const prev = process.env.MOGA_CACHE_TOTAL_MB;
  process.env.MOGA_CACHE_TOTAL_MB = '1';
  t.after(() => {
    if (prev === undefined) delete process.env.MOGA_CACHE_TOTAL_MB;
    else process.env.MOGA_CACHE_TOTAL_MB = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const a = path.join(dir, 'a/out'),
    b = path.join(dir, 'b/out');
  const file = (out: string, name: string) => path.join(out, 'cache/frames', name);
  for (const out of [a, b]) fs.mkdirSync(path.dirname(file(out, 'x')), { recursive: true });
  const original = path.join(dir, 'b', 'original');
  fs.writeFileSync(original, 'untouched');
  fs.writeFileSync(file(a, 'old'), Buffer.alloc(MIB / 4));
  fs.linkSync(file(a, 'old'), file(b, 'alias'));
  assert.equal(volumeUsage(a).held, MIB / 4);
  assert.equal(volumeUsage(b).held, MIB / 4);
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
 import fs from 'node:fs';
 import {reserveCache} from '${new URL('../ops/volume-cache.ts', import.meta.url).href}';
 const [,out,tmp]=process.argv;
 reserveCache(out,tmp,524288);
 fs.writeFileSync(tmp,Buffer.alloc(131072));
 process.stdout.write('ready');
 setInterval(()=>{},1000);`,
      a,
      file(a, 'partial'),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  t.after(() => {
    if (child.exitCode === null && !child.signalCode) child.kill();
  });
  const exit = once(child, 'exit');
  await Promise.race([
    once(child.stdout, 'data'),
    exit.then(() => {
      throw Error('writer ended');
    }),
  ]);
  assert.equal(volumeUsage(b).pending, (3 * MIB) / 8);
  assert.equal(volumeUsage(b).held, (3 * MIB) / 8);
  await assert.rejects(frameCache(path.dirname(b)).put('over', Buffer.alloc(MIB / 4 + 1)));
  assert.equal(fs.existsSync(file(b, 'over')), false);
  child.kill('SIGKILL');
  await exit;
  assert.equal(volumeUsage(b).pending, 0);
  assert.equal(volumeUsage(b).held, (3 * MIB) / 8);
  await frameCache(path.dirname(b)).put('fits', Buffer.alloc((5 * MIB) / 8));
  assert.equal(volumeUsage(a).held, MIB);
  assert.equal(fs.readFileSync(original, 'utf8'), 'untouched');
  assert.deepEqual(fs.readdirSync(path.dirname(file(b, 'x'))).sort(), ['alias', 'fits']);
});

test('seed 2380: two projects publish, partially write, refuse and cancel', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'volume-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirs = ['a', 'b'].map((x) => path.join(root, x, 'out'));
  for (const d of dirs) fs.mkdirSync(path.join(d, 'covers'), { recursive: true });
  let seed = 2380,
    held = 0;
  const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 80; i++) {
    const dir = dirs[draw() % 2]!;
    const tmp = path.join(dir, 'covers', i + '.part');
    const size = 1 + (draw() % 4096);
    const release = reserveCache(dir, tmp, size);
    try {
      const bytes = draw() % (size + 1);
      fs.writeFileSync(tmp, Buffer.alloc(bytes));
      const usage = volumeUsage(dir);
      assert.equal(usage.held + usage.pending, held + size);
      if (draw() % 3) {
        fs.renameSync(tmp, tmp + '.png');
        held += bytes;
      } else fs.unlinkSync(tmp);
    } finally {
      release();
    }
    assert.equal(volumeUsage(dir).held, held);
    assert.equal(volumeUsage(dir).pending, 0);
  }
});

test('reclaim a cold generated frame across projects without touching an active frame or a replaced file', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'two-'));
  const before = process.env.MOGA_CACHE_TOTAL_MB;
  process.env.MOGA_CACHE_TOTAL_MB = '1';
  t.after(() => {
    if (before === undefined) delete process.env.MOGA_CACHE_TOTAL_MB;
    else process.env.MOGA_CACHE_TOTAL_MB = before;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const a = frameCache(path.join(root, 'a')),
    b = frameCache(path.join(root, 'b'));
  const cold = new Date(0);
  await a.put('live', Buffer.alloc(MIB / 4));
  await a.put('cold', Buffer.alloc(MIB / 4));
  await a.put('changed', Buffer.alloc(8));
  fs.renameSync(a.file('changed'), path.join(root, 'saved'));
  fs.writeFileSync(a.file('changed'), 'original');
  for (const key of ['changed', 'cold', 'live']) fs.utimesSync(a.file(key), cold, cold);
  assert.ok(a.has('live'));
  await b.put('new', Buffer.alloc((3 * MIB) / 4 - 8));
  assert.ok(a.has('live'));
  assert.equal(a.has('cold'), false);
  assert.equal(fs.readFileSync(a.file('changed'), 'utf8'), 'original');
  assert.equal(volumeUsage(path.join(root, 'a/out')).held, MIB);
});

test('low space and refusal leave no writer or cache file', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'low-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, 'out');
  fs.mkdirSync(out);
  const stat = fs.statfsSync(out);
  const low = t.mock.method(fs, 'statfsSync', () => ({ ...stat, bavail: 0 }));
  try {
    await assert.rejects(frameCache(root).put('denied', Buffer.alloc(128)));
    assert.equal(volumeUsage(out).pending, 0);
    assert.equal(volumeUsage(out).held, 0);
  } finally {
    low.mock.restore();
  }
  await frameCache(root).put('accepted', Buffer.alloc(128));
  assert.equal(volumeUsage(out).held, 128);
});

test('the same out directory through two names spends once, and a failed publish can be retried', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'out'),
    alias = path.join(dir, 'alias');
  fs.mkdirSync(path.join(root, 'covers'), { recursive: true });
  fs.symlinkSync(root, alias, 'junction');
  const target = path.join(alias, 'covers', 'key');
  const tmp = target + '.part';
  const release = reserveCache(alias, tmp, 20, target);
  try {
    fs.writeFileSync(tmp, Buffer.alloc(20));
    assert.equal(volumeUsage(root).held, 20);
    assert.throws(
      () =>
        release(() => {
          throw Error('rename failed');
        }),
      /rename failed/,
    );
    assert.equal(volumeUsage(alias).held, 20);
    release(() => fs.renameSync(tmp, target));
  } finally {
    release();
  }
  assert.equal(volumeUsage(root).pending, 0);
  assert.equal(volumeUsage(alias).held, 20);
});

test('two independent file systems have independent reservations', (t) => {
  if (process.platform !== 'linux' || !fs.existsSync('/dev/shm') || fs.statSync(os.tmpdir()).dev === fs.statSync('/dev/shm').dev)
    return t.skip('needs two distinct writable temporary volumes');
  const first = fs.mkdtempSync(path.join(os.tmpdir(), 'account-'));
  t.after(() => fs.rmSync(first, { recursive: true, force: true }));
  const second = fs.mkdtempSync('/dev/shm/moga-2380-');
  t.after(() => fs.rmSync(second, { recursive: true, force: true }));
  const release = reserveCache(first, path.join(first, 'pending'), 1234);
  try {
    assert.equal(volumeUsage(first).pending, 1234);
    assert.equal(volumeUsage(second).pending, 0);
  } finally {
    release();
  }
});

test('two processes writing at once, one killed and started again, stay within one total', { timeout: 60000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'race-'));
  const before = process.env.MOGA_CACHE_TOTAL_MB;
  process.env.MOGA_CACHE_TOTAL_MB = '1';
  t.after(() => {
    if (before === undefined) delete process.env.MOGA_CACHE_TOTAL_MB;
    else process.env.MOGA_CACHE_TOTAL_MB = before;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const projects = ['a', 'b'].map((name) => path.join(root, name));
  const caches = projects.map((dir) => frameCache(dir));
  for (const [i, dir] of projects.entries()) {
    await caches[i]!.put('playing', Buffer.alloc(MIB / 8));
    fs.writeFileSync(path.join(dir, 'original.mov'), 'untouched');
  }
  // What the folders hold, read from the disk and not through the account.
  const onDisk = () =>
    caches.reduce((sum, c) => {
      const folder = path.dirname(c.file('x'));
      return sum + fs.readdirSync(folder).reduce((n, name) => n + fs.statSync(path.join(folder, name)).size, 0);
    }, 0);
  const writer = (dir: string, seed: number, count: number) => {
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
 import fs from 'node:fs';
 import {frameCache} from '${new URL('../ops/cache-store.ts', import.meta.url).href}';
 const [,dir,start,count]=process.argv;
 const cache=frameCache(dir);
 let seed=Number(start);
 const draw=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0);
 for(let i=0;i<Number(count);i++){
  const key=start+'-'+i;
  let said='kept';
  try{
   await cache.put(key,Buffer.alloc(1+(draw()>>>8)%${MIB / 2}));
   try{fs.utimesSync(cache.file(key),0,0)}catch(e){if(e.code!=='ENOENT')throw e}
  }catch(e){
   if(!/Insufficient cache disk space/.test(String(e)))throw e;
   said='refused';
  }
  process.stdout.write(said+'\\n');
 }`,
        dir,
        String(seed),
        String(count),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    t.after(() => {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
    });
    const said = { kept: 0, refused: 0 };
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      for (const line of text.split('\n')) if (line === 'kept' || line === 'refused') said[line]++;
    });
    return { child, said, exit: once(child, 'exit') };
  };
  let ended = false,
    samples = 0,
    peak = 0;
  const watch = (async () => {
    while (!ended) {
      const { held, pending } = volumeUsage(path.join(projects[0]!, 'out'));
      assert.ok(held + pending <= MIB, `${held} held and ${pending} reserved`);
      peak = Math.max(peak, held + pending);
      samples++;
      await new Promise((done) => setTimeout(done, 5));
    }
  })();
  const other = writer(projects[1]!, 2381, 120);
  const killed = writer(projects[0]!, 2380, 1e6);
  while (killed.said.kept < 20 && killed.child.exitCode === null) await once(killed.child.stdout, 'data');
  killed.child.kill('SIGKILL');
  assert.deepEqual(await killed.exit, [null, 'SIGKILL']);
  const again = writer(projects[0]!, 2382, 120);
  assert.deepEqual(await Promise.all([other.exit, again.exit]), [
    [0, null],
    [0, null],
  ]);
  ended = true;
  await watch;
  for (const { said } of [other, again]) assert.ok(said.kept > 0);

  const full = volumeUsage(path.join(projects[0]!, 'out'));
  assert.equal(full.pending, 0);
  assert.equal(full.held, onDisk());
  // A writer killed between naming its file and recording it leaves one the account never evicts: its project's sweep does.
  const folder = path.dirname(caches[0]!.file('x'));
  for (const name of fs.readdirSync(folder)) if (name.startsWith('2380-')) fs.utimesSync(path.join(folder, name), 0, 0);
  sweepFolder(folder, 0, { match: (name) => name.startsWith('2380-') });
  await caches[0]!.put('next', Buffer.alloc((3 * MIB) / 4));
  const after = volumeUsage(path.join(projects[1]!, 'out'));
  t.diagnostic(
    `writers ${JSON.stringify([killed.said, other.said, again.said])}, ${samples} counts, peak ${peak} of ${MIB}; ` +
      `before cleanup ${full.held}, after ${after.held}`,
  );
  // Every cold frame went to make room; the frames being played and the originals stayed.
  assert.equal(after.held, MIB);
  assert.equal(onDisk(), MIB);
  for (const [i, cache] of caches.entries()) {
    assert.ok(cache.has('playing'));
    assert.equal(fs.readFileSync(path.join(projects[i]!, 'original.mov'), 'utf8'), 'untouched');
  }
});
