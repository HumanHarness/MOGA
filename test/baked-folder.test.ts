// A folder of baked frames that a film does not fit in (ops/baked-folder.ts, #3242): played again and again, as much of
// the film is found there as fits; an edit's frames take the place of those from before it; what was used lately is
// never let go. The rules are BakedFolder.tla's (formal/frame-supply), walked here over the real folder.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IN_USE_MS, MIB } from '../ops/disk-budget.ts';
import { bakedFramePath, putBakedFrame, usedBakedFrame } from '../ops/engine-baked.ts';

const SIZE = 1000;
const name = (edit: number, frame: number) => `${edit.toString(16).padStart(8, '0')}${frame.toString(16).padStart(24, '0')}.rgba.z`;

/** A project whose folder holds `frames` frames, and a clock that only the test moves. */
function folder(t: TestContext, frames: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-folder-'));
  process.env.MOGA_BAKE_CACHE_MB = String((frames * SIZE) / MIB);
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const utimes = fs.utimesSync;
  t.mock.method(fs, 'utimesSync', (f: string) => utimes(f, now / 1000, now / 1000));
  const write = fs.writeFileSync;
  // a file written has the test's time, as it has the system's
  t.mock.method(fs, 'writeFileSync', (f: string, b: Uint8Array) => {
    write(f, b);
    utimes(f, now / 1000, now / 1000);
  });
  t.after(() => {
    delete process.env.MOGA_BAKE_CACHE_MB;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const at = path.join(dir, 'out', 'baked', 'engine');
  let since: number | undefined = now;
  let locked: (name: string) => boolean = () => false;
  const rm = fs.rmSync;
  t.mock.method(fs, 'rmSync', (f: string, o?: fs.RmOptions) => {
    if (locked(path.basename(f))) throw Object.assign(new Error('in use'), { code: 'EBUSY' });
    rm(f, o);
  });
  return {
    at,
    held: () => (fs.existsSync(at) ? fs.readdirSync(at) : []),
    pass: (ms: number) => (now += ms),
    now: () => now,
    edited: () => (since = ++now),
    /** The writer no longer says since when the film stands so, as a browser tab's does not; or does again. */
    unsaid: (un: boolean) => (since = un ? undefined : now),
    /** Which files cannot be removed: open in a reader, on Windows. */
    lock: (which: (name: string) => boolean) => (locked = which),
    /** Shows a frame, 33 ms after the one before: from the disk, or drawn and then offered to it. */
    async show(edit: number, frame: number) {
      now += 33;
      const file = bakedFramePath(dir, name(edit, frame))!;
      if (fs.existsSync(file)) {
        usedBakedFrame(file);
        return true;
      }
      await putBakedFrame(dir, name(edit, frame), new Uint8Array(SIZE), false, 'engine', since);
      return false;
    },
  };
}

test('a film longer than the folder finds all that fits of it there, play after play', async (t) => {
  const f = folder(t, 80);
  const play = async (edit: number) => {
    let found = 0;
    for (let n = 0; n < 100; n++) if (await f.show(edit, n)) found++;
    return found;
  };
  assert.equal(await play(1), 0);
  for (let n = 0; n < 3; n++) assert.equal(await play(1), 80);
  // edited a moment later, the frames of before are no reason to keep none of now
  f.edited();
  assert.equal(await play(2), 0);
  assert.equal(await play(2), 80);
});

test('a stretch played in a long film is kept once what was played before it has rested', async (t) => {
  const f = folder(t, 80);
  for (let n = 0; n < 100; n++) await f.show(1, n);
  f.pass(IN_USE_MS);
  for (let n = 5000; n < 5040; n++) await f.show(1, n);
  for (let n = 5000; n < 5040; n++) assert.ok(await f.show(1, n));
});

test('frames the sweep of all the caches let go leave their room at once', async (t) => {
  const f = folder(t, 80);
  for (let n = 0; n < 80; n++) await f.show(1, n);
  for (const n of f.held()) fs.rmSync(path.join(f.at, n));
  for (let n = 100; n < 180; n++) await f.show(1, n);
  assert.equal(f.held().length, 80);
});

test('frames that cannot be removed are passed over, and with none that can the new one is not kept', async (t) => {
  for (const unsaid of [true, false]) {
    const f = folder(t, 20);
    f.unsaid(unsaid);
    for (let n = 0; n < 20; n++) await f.show(1, n);
    f.pass(IN_USE_MS);
    f.lock((n) => n !== name(1, 7));
    await f.show(1, 20);
    assert.ok(!f.held().includes(name(1, 7)) && f.held().includes(name(1, 20)));
    f.pass(IN_USE_MS);
    f.lock(() => true);
    await f.show(1, 21);
    assert.ok(!f.held().includes(name(1, 21)));
    assert.equal(f.held().length, 20);
    f.lock(() => false);
    t.mock.restoreAll();
  }
});

test('frames shown, edits, rests and another process in a random order: the budget holds, and nothing in use goes', async (t) => {
  const f = folder(t, 30);
  let seed = 3242;
  const random = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  let edit = 0;
  /** when each frame of the film as it stands was used last */
  let used = new Map<string, number>();
  let others = 0;
  let said = true;
  let locked = false;
  for (let step = 0; step < 3000; step++) {
    const op = random(60);
    if (op === 0) {
      edit++;
      used = new Map();
      said = random(3) > 0;
      if (said) f.edited();
      else f.unsaid(true);
      locked = random(3) === 0;
      f.lock(() => locked && random(2) === 0);
    } else if (op === 1) f.pass(random(2 * IN_USE_MS));
    else if (op === 2 && fs.existsSync(f.at)) {
      // another window of the project keeps a frame, or the sweep of all the caches lets one go
      others++;
      fs.writeFileSync(path.join(f.at, name(0xffff, others)), new Uint8Array(SIZE));
    } else if (op === 3 && f.held().length) {
      const gone = f.held()[random(f.held().length)]!;
      fs.rmSync(path.join(f.at, gone));
      used.delete(gone);
    } else {
      const frame = random(50);
      const before = new Set(f.held());
      const found = await f.show(edit, frame);
      const held = new Set(f.held());
      for (const n of before) if (said && !held.has(n)) assert.ok(f.now() - (used.get(n) ?? 0) >= IN_USE_MS, `step ${step}: ${n} was in use`);
      if (held.has(name(edit, frame))) used.set(name(edit, frame), f.now());
      assert.ok(locked || found || held.has(name(edit, frame)) || held.size >= 30 - others, `step ${step}: room, and a frame not kept`);
    }
    // what others wrote is seen within half a minute
    if (op === 1) {
      others = 0;
      await f.show(edit, 0);
    }
    assert.ok(f.held().length <= 30 + others + 1, `step ${step}: ${f.held().length} frames`);
  }
});
