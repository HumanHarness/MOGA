// SEED=2380 STEPS=300 node scripts/tests.ts fast test/cache-sweep.test.ts
// Every project's caches on a volume keep to one total, and leave the volume its floor (ops/cache-sweep.ts,
// docs/decisions/frame-supply.md#disk-total). The walk takes the actions of formal/frame-supply/DiskTotal.tla on real
// files and holds its rules: RoomLeft, UseSpared, OneSweep, Settles.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cache-sweep-')));
process.env.MOGA_HOME = path.join(base, 'home');
const { cachesHeld, emptyCaches, noteCaches, sweepCaches } = await import('../ops/cache-sweep.ts');
const { freeFloor, GIB, IN_USE_MS, leavesRoom, MIB } = await import('../ops/disk-budget.ts');
const { putBakedFrame } = await import('../ops/engine-baked.ts');
const { forgetFootage } = await import('../ops/footage-cache.ts');
after(() => fs.rmSync(base, { recursive: true, force: true }));

const HOUR = 3600_000;
const list = () => path.join(process.env.MOGA_HOME!, 'caches');
/** A pid no process has now: one that ran and ended. */
const gone = spawnSync(process.execPath, ['-e', '']).pid;

function project(name: string) {
  const dir = path.resolve(base, name);
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  noteCaches(dir);
  return dir;
}
function file(dir: string, at: string, size: number, used: number) {
  const f = path.join(dir, 'out', at);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, Buffer.alloc(size));
  fs.utimesSync(f, used / 1000, used / 1000);
  return f;
}
const reset = () => {
  for (const d of fs.readdirSync(base)) fs.rmSync(path.join(base, d), { recursive: true, force: true });
  forgetFootage();
};
const roomy = async () => ({ size: 1000 * GIB, free: 500 * GIB });

test('projects share one total: the cheapest to make again goes first, then what was used longest ago in any of them', async () => {
  reset();
  const now = Date.now();
  const [a, b] = [project('a1'), project('b1')];
  const strip = file(a, 'strips/s.webp', 100, now - HOUR);
  const oldest = file(b, 'baked/engine/old.rgba.z', 100, now - 9 * HOUR);
  const older = file(a, 'baked/engine/older.rgba.z', 100, now - 5 * HOUR);
  const newer = file(b, 'baked/engine/newer.rgba.z', 100, now - 2 * HOUR);
  file(a, 'footage/clip@30/1.jpg', 100, now - 20 * HOUR);
  fs.utimesSync(path.join(a, 'out/footage/clip@30'), (now - 20 * HOUR) / 1000, (now - 20 * HOUR) / 1000);
  const [r] = (await sweepCaches({ total: () => 340, volume: roomy }))!;
  assert.deepEqual([r.projects, r.before, r.bytes], [2, 500, 300]);
  assert.ok(!fs.existsSync(strip) && !fs.existsSync(oldest));
  assert.ok(fs.existsSync(older) && fs.existsSync(newer) && fs.existsSync(path.join(a, 'out/footage/clip@30/1.jpg')));
  // under it, nothing goes
  assert.equal((await sweepCaches({ total: () => 340, volume: roomy }))![0].removed, 0);
});

test('a person sees what each project holds and empties one or all, and what is in use stays', async () => {
  reset();
  const now = Date.now();
  const [a, b] = [project('a5'), project('b5')];
  const film = path.join(a, 'compositions/main.tsx');
  fs.mkdirSync(path.dirname(film), { recursive: true });
  fs.writeFileSync(film, 'a film');
  const exported = file(a, 'main.mp4', 70, now - HOUR);
  const idle = file(a, 'baked/engine/idle.rgba.z', 100, now - HOUR);
  const half = file(a, `strips/half.${gone}.part`, 10, now - HOUR);
  const playing = file(b, 'baked/engine/playing.rgba.z', 200, now);
  const cover = file(b, 'covers/c.webp', 30, now - HOUR);
  const seen = await cachesHeld();
  assert.deepEqual(
    [seen.bytes, seen.kinds, seen.projects],
    [
      330,
      { baked: 300, covers: 30 },
      [
        { dir: b, bytes: 230 },
        { dir: a, bytes: 100 },
      ],
    ],
  );
  assert.ok(fs.existsSync(half), 'looking removes nothing');
  assert.deepEqual(await emptyCaches(a), { freed: 100 });
  assert.ok(!fs.existsSync(idle) && fs.existsSync(cover), "one project's go alone");
  assert.deepEqual(await emptyCaches(), { freed: 30 });
  assert.ok(!fs.existsSync(cover) && fs.existsSync(playing));
  assert.ok(fs.existsSync(film) && fs.existsSync(exported), 'nothing of the person goes');
});

test('a file read while the sweep is at work stays', async () => {
  reset();
  const start = Date.now();
  const a = project('a4');
  const first = file(a, 'strips/s.webp', 100, start - HOUR);
  const read = file(a, 'baked/engine/read.rgba.z', 100, start - HOUR);
  const now = () => {
    if (!fs.existsSync(first)) fs.utimesSync(read, start / 1000, start / 1000);
    return start;
  };
  await sweepCaches({ now, total: () => 50, volume: roomy });
  assert.ok(!fs.existsSync(first) && fs.existsSync(read));
});

test('each volume has its own total: one that is over gives up its own files and none on another', async (t) => {
  reset();
  const shm = '/dev/shm';
  if (!fs.existsSync(shm) || fs.statSync(shm).dev === fs.statSync(base).dev) return t.skip('one volume here');
  const second = fs.mkdtempSync(path.join(shm, 'moga-cache-sweep-'));
  t.after(() => fs.rmSync(second, { recursive: true, force: true }));
  const now = Date.now();
  const [here, there] = [project('here'), project(path.join(second, 'there'))];
  // the longest unused of all is on the volume with room
  const old = [1, 2, 3].map((i) => file(here, `baked/engine/${i}.rgba.z`, 100, now - (20 + i) * HOUR));
  const [first, last] = [file(there, 'baked/engine/1.rgba.z', 100, now - 9 * HOUR), file(there, 'baked/engine/2.rgba.z', 100, now - 2 * HOUR)];
  const swept = (await sweepCaches({ total: (out) => (out.startsWith(second) ? 120 : 1000), volume: roomy }))!;
  assert.equal(swept.length, 2);
  assert.ok(old.every((f) => fs.existsSync(f)));
  assert.ok(!fs.existsSync(first));
  assert.ok(fs.existsSync(last));
});

test('a volume short of room gets it back, from what is not in use, and a preview keeps no frame there', async (t) => {
  reset();
  const now = Date.now();
  const a = project('a2');
  const idle = file(a, 'baked/pages/idle.rgba.z', 1000, now - HOUR);
  const inUse = file(a, 'baked/pages/used.rgba.z', 1000, now - 1000);
  const size = 100 * GIB;
  await sweepCaches({ volume: async () => ({ size, free: freeFloor(size) - 5000 }) });
  assert.ok(!fs.existsSync(idle) && fs.existsSync(inUse));

  const name = '0'.repeat(32) + '.rgba.z';
  let free = freeFloor(size) + 10;
  t.mock.method(fs, 'statfsSync', () => ({ blocks: size / 4096, bavail: free / 4096, bsize: 4096 }));
  assert.equal(await putBakedFrame(a, name, new Uint8Array(11)), false);
  assert.ok(!fs.existsSync(path.join(a, 'out/baked/engine', name)));
  free += 1;
  assert.equal(await putBakedFrame(a, name, new Uint8Array(11)), true);
});

test('a project deleted leaves the list; one on a drive not plugged in stays on it', async () => {
  reset();
  const [a, b] = [project('here/a3'), project('drive/b3')];
  assert.equal(fs.readdirSync(list()).length, 2);
  fs.rmSync(a, { recursive: true });
  fs.rmSync(path.dirname(b), { recursive: true });
  await sweepCaches({ volume: roomy });
  assert.deepEqual(
    fs.readdirSync(list()).map((n) => JSON.parse(fs.readFileSync(path.join(list(), n), 'utf8')).out),
    [path.join(b, 'out')],
  );
});

/** Numbers from a seed, the same each run. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

for (const seed of process.env.SEED ? [Number(process.env.SEED)] : [2380, 2105, 6])
  test(`random writes, reads, full disks, sweeps and crashes keep the total and spare what is in use (seed ${seed})`, async (t) => {
    reset();
    const rand = seeded(seed);
    const pick = <T>(all: readonly T[]) => all[Math.floor(rand() * all.length)];
    const projects = ['p', 'q', 'r'].map((n) => project(`${n}-${seed}`));
    const UNIT = MIB;
    const size = 100 * GIB;
    const floor = freeFloor(size);
    const total = 8 * UNIT;
    // files stand for a mebibyte each and hold a byte: what is on the volume is counted, not taken from this one
    const files = new Set<string>();
    let others = 0;
    const free = () => floor + 14 * UNIT - (files.size + others) * UNIT;
    t.mock.method(fs, 'statfsSync', () => ({ blocks: size / 4096, bavail: Math.max(0, free()) / 4096, bsize: 4096 }));
    let now = Date.now();
    const used = new Map<string, number>();
    const places = ['baked/engine', 'baked/pages', 'cache/frames', 'covers', 'strips'];
    const scale = (n: number) => n / UNIT;
    // a sweep is at work from when it asks about the volume, under the lock, until it answers
    let atWork = 0;
    const sweep = async () => {
      let mine = 0;
      const volume = async () => {
        mine = 1;
        assert.equal(++atWork, 1, 'two sweeps at once');
        return { size, free: floor + scale(free() - floor) };
      };
      const swept = await sweepCaches({ now: () => now, total: () => scale(total), volume });
      atWork -= mine;
      return swept;
    };
    let serial = 0;
    for (let i = 0; i < Number(process.env.STEPS ?? 300); i++) {
      const what = rand();
      if (what < 0.45) {
        const dir = pick(projects);
        const before = free();
        if (!leavesRoom(path.join(dir, 'out'), UNIT)) continue;
        assert.ok(before - UNIT >= floor, `step ${i}: a write took the floor`);
        const f = file(dir, `${pick(places)}/${++serial}.rgba.z`, 1, now);
        files.add(f);
        used.set(f, now);
      } else if (what < 0.6 && files.size) {
        const f = pick([...files]);
        fs.utimesSync(f, now / 1000, now / 1000);
        used.set(f, now);
      } else if (what < 0.75) now += rand() * 2 * IN_USE_MS;
      else if (what < 0.8) others = Math.floor(rand() * 8);
      else if (what < 0.84) {
        // a sweep that died holding the lock, and a writer that died with its file half written
        const lock = path.join(list(), 'sweep.writer');
        fs.mkdirSync(lock, { recursive: true });
        fs.writeFileSync(path.join(lock, `.part-${gone}.x`), '');
        file(pick(projects), `baked/engine/${++serial}.rgba.z.${gone}.part`, 1, now);
      } else {
        // now and then a person empties one project's instead, or everyone's (Empty in the model)
        const named = what < 0.88 ? pick([...projects, undefined]) : null;
        const empty = () => sweepCaches({ now: () => now, only: named ? path.join(named, 'out') : undefined, total: () => 0, volume: roomy });
        const both = await Promise.all(named === null ? [sweep(), sweep()] : [empty(), sweep()]);
        // the second finds the first at work, or comes after it is done and sweeps too
        assert.ok(both.some(Boolean), `step ${i}: neither swept`);
        if (named !== null) {
          const idle = [...files].filter((f) => (!named || f.startsWith(named + path.sep)) && now - used.get(f)! >= IN_USE_MS && fs.existsSync(f));
          assert.deepEqual(both[0] ? idle : [], [], `step ${i}: emptied, and a file no one uses stayed`);
        }
        for (const f of files) {
          if (fs.existsSync(f)) continue;
          assert.ok(now - used.get(f)! >= IN_USE_MS, `step ${i}: a file in use went`);
          files.delete(f);
        }
      }
    }
    // everyone stops: one sweep brings them under the total, with the floor free again and nothing half written left
    now += 2 * IN_USE_MS;
    await sweep();
    for (const f of files) if (!fs.existsSync(f)) files.delete(f);
    assert.ok(files.size * UNIT <= total, `${files.size} files past the total`);
    assert.ok(leavesRoom(path.join(projects[0], 'out'), UNIT) || files.size === 0, 'a new frame finds no room');
    const left = projects.flatMap((p) => fs.readdirSync(p, { recursive: true }).map(String)).filter((n) => n.endsWith('.part'));
    assert.deepEqual(left, []);
  });
