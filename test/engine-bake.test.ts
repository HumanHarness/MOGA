// The engine preview's bake (runtime/engine-bake.ts, ops/engine-baked.ts): a second played too slowly is baked while
// the preview rests and shown from its bake after; the folder keeps to its budget; the stamp follows the files.
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { within, noteHeld, cacheTotal } from '../ops/disk-budget.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baker, type Quality } from '../runtime/engine-bake.ts';
import type { Answered, Ask } from '../runtime/engine-serve.ts';
import { bakedFramePath, bakedStamp, namedStamp, pruneBakedFrames, putBakedFrame, usedBakedFrame } from '../ops/engine-baked.ts';

const rate = { num: 10, den: 1 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** An engine and a server in memory: frames are keyed by their number, read back as one byte, "encoded" as is. */
function world(files = new Map<string, Uint8Array>(), owed = false, quality?: () => Quality, looked: () => Promise<void> = async () => {}) {
  const asked: string[] = [];
  const read: Ask[] = [];
  const sizes: unknown[] = [];
  const shown: number[] = [];
  /** Baked frames read, by number. */
  const gets: number[] = [];
  const ask = async (req: Ask, bytes?: Uint8Array): Promise<Answered> => {
    asked.push(req.op as string);
    if (req.op === 'meta') return { answer: { width: 2, height: 1, rate, frames: 40, duration: 4 } };
    if (req.op === 'key')
      return { answer: { key: (req.scale ?? '') + (req.still ? 's' : '') + String((req.at as { frame: number }).frame).padStart(32, '0') } };
    if (req.op === 'encode') return { answer: {}, bytes };
    if (req.op === 'show') {
      sizes.push([req.width, req.height]);
      shown.push(bytes![0]!);
      return { answer: bytes![1] === 0xff ? { miss: 'corrupt' } : {} };
    }
    return { answer: {} };
  };
  const exactly = async (req: Ask): Promise<Answered> => {
    read.push(req);
    return {
      answer: { width: 2, height: 1, pages: [{ owed }] },
      bytes: new Uint8Array([(req.at as { frame: number }).frame, 0, 0, 0, 0, 0, 0, 0]),
    };
  };
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.pathname === '/api/baked-stamp') return new Response(JSON.stringify({ stamp: 's1' }));
    const name = u.pathname.slice('/baked/engine/'.length);
    if (init?.method === 'PUT') {
      files.set(name, new Uint8Array(init.body as Uint8Array));
      return new Response(null, { status: 204 });
    }
    const f = files.get(name);
    gets.push(parseInt(name));
    return f ? new Response(f as BufferSource) : new Response('not baked', { status: 404 });
  }) as typeof fetch;
  const keptOf = async (names: string[]) => {
    const kept = names.filter((n) => files.has(`${n}.rgba.z`));
    await looked();
    return kept;
  };
  return { files, asked, shown, gets, read, sizes, b: baker(ask, exactly, 'http://stage/', '', null, quality, keptOf) };
}

test('a preview bakes at its picked quality, and never shows a frame baked at another', async () => {
  let quality: Quality = {};
  const { files, read, sizes, b } = world(undefined, false, () => quality);
  const heavy = async () => {
    for (let f = 0; f < 10; f += 3) b.played(f, rate, 2, false);
    b.rest(0, rate);
    await sleep(900);
  };
  await heavy();
  assert.equal(await b.show({ frame: 3, rate }), true);
  assert.ok(read.every((r) => r.scale === undefined));
  const full = files.size;
  quality = { scale: 0.5 };
  b.forget();
  assert.equal(await b.show({ frame: 3, rate }), false);
  await heavy();
  assert.equal(files.size, 2 * full);
  assert.equal(read.at(-1)!.scale, 0.5);
  assert.equal(await b.show({ frame: 3, rate }), true);
  assert.deepEqual(sizes, [
    [2, 1],
    [1, 1],
  ]);
  // nor one drawn with motion blur, once that is off
  quality = { scale: 0.5, still: true };
  b.forget();
  assert.equal(await b.show({ frame: 3, rate }), false);
});

test('a second whose frames the clock skipped is baked while the preview rests, then shown from its bake', async () => {
  const { files, shown, b } = world();
  // second 0 kept up; second 1 skipped a frame in every three
  for (let f = 0; f < 10; f++) b.played(f, rate, 0, false);
  for (let f = 10; f < 20; f += 3) b.played(f, rate, 2, false);
  b.rest(25, rate);
  await sleep(900);
  assert.deepEqual(
    [...files.keys()].sort(),
    Array.from({ length: 10 }, (_, k) => `${String(10 + k).padStart(32, '0')}.rgba.z`),
  );
  // frame 12 shows from its bake; frame 3 (a second that kept up) is drawn
  assert.equal(await b.show({ frame: 12, rate }), true);
  assert.deepEqual(shown, [12]);
  assert.equal(await b.show({ frame: 3, rate }), false);
});

test('the frames before a baked stretch, drawn, have its first files read ahead, and one passed over is let go', async () => {
  const { gets, b } = world();
  for (let f = 10; f < 20; f += 3) b.played(f, rate, 2, false);
  b.rest(25, rate);
  await sleep(900);
  // a play starts
  b.stop();
  gets.length = 0;
  assert.equal(await b.show({ frame: 9, rate }), false);
  assert.ok(gets.includes(10), 'the first baked frame is on its way while the last drawn one shows');
  assert.equal(await b.show({ frame: 10, rate }), true);
  assert.equal(gets.filter((f) => f === 10).length, 1);
  // the clock passes over the frames read ahead: played again, they are read again
  await b.show({ frame: 18, rate });
  await b.show({ frame: 11, rate });
  assert.equal(gets.filter((f) => f === 11).length, 2);
});

test('pages that came late make a second heavy too, and a play or a draw stops a bake where it is', async () => {
  const { files, b } = world();
  for (let f = 0; f < 10; f++) b.played(f, rate, 0, f % 2 === 0);
  b.rest(0, rate);
  b.stop();
  await sleep(900);
  assert.equal(files.size, 0);
  b.rest(0, rate);
  await sleep(900);
  assert.equal(files.size, 10);
});

test('a baked frame found damaged is drawn and baked again', async () => {
  const { files, b: first } = world();
  for (let f = 0; f < 10; f += 2) first.played(f, rate, 1, false);
  first.rest(0, rate);
  await sleep(900);
  const name = `${'4'.padStart(32, '0')}.rgba.z`;
  files.set(name, new Uint8Array([4, 0xff]));
  // the next session finds the damaged file kept, shows it, and is told it is damaged
  const { b } = world(files);
  for (let f = 0; f < 10; f += 2) b.played(f, rate, 1, false);
  b.rest(0, rate);
  await sleep(900);
  assert.equal(await b.show({ frame: 4, rate }), false);
  b.rest(0, rate);
  await sleep(900);
  assert.deepEqual([...files.get(name)!].slice(0, 2), [4, 0]);
  assert.equal(await b.show({ frame: 4, rate }), true);
});

test('a new composition forgets what was heavy and baked', async () => {
  const { files, b } = world();
  for (let f = 0; f < 10; f += 2) b.played(f, rate, 1, false);
  b.forget();
  b.rest(0, rate);
  await sleep(900);
  assert.equal(files.size, 0);
});

test('what an earlier session baked is shown from the first play on, nothing played slowly before (#2899)', async () => {
  const { files, b: first } = world();
  for (let f = 10; f < 20; f += 3) first.played(f, rate, 2, false);
  first.rest(12, rate);
  await sleep(900);
  const { b, read, shown } = world(files);
  b.rest(0, rate);
  await sleep(900);
  assert.equal(await b.show({ frame: 12, rate }), true);
  assert.deepEqual(shown, [12]);
  assert.equal(await b.show({ frame: 3, rate }), false);
  assert.equal(read.length, 0, 'nothing is drawn for it');
});

test('baked frames are kept under their key only, within the budget, the one used longest ago going first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-baked-'));
  assert.equal(bakedFramePath(dir, '../x.rgba.z'), null);
  assert.throws(() => putBakedFrame(dir, 'nope.rgba.z', new Uint8Array(4)));
  const name = (n: number) => `${String(n).padStart(32, '0')}.rgba.z`;
  for (let n = 0; n < 10; n++) {
    putBakedFrame(dir, name(n), new Uint8Array(1000));
    const t = new Date(Date.now() - (10 - n) * 1000);
    fs.utimesSync(bakedFramePath(dir, name(n))!, t, t);
  }
  // frame 0, read just now, is used last
  usedBakedFrame(bakedFramePath(dir, name(0))!);
  const r = pruneBakedFrames(dir, 5000);
  assert.ok(r.bytes <= 4000, `${r.bytes}`);
  // when the last of those let go had been used: longer ago than any that stayed
  assert.ok(r.newest! < fs.statSync(bakedFramePath(dir, name(7))!).mtimeMs);
  const left = fs.readdirSync(path.join(dir, 'out', 'baked', 'engine')).sort();
  assert.deepEqual(left, [0, 7, 8, 9].map(name));
});

test('keeping a frame asks the disk about no more files in a full folder than in an empty one', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-baked-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const name = (n: number) => `${String(n).padStart(32, '0')}.rgba.z`;
  const stat = fs.statSync;
  let asked = 0;
  t.mock.method(fs, 'statSync', (...args: Parameters<typeof stat>) => {
    asked++;
    return Reflect.apply(stat, fs, args);
  });
  const put = (n: number) => {
    asked = 0;
    assert.ok(putBakedFrame(dir, name(n), new Uint8Array(1000)));
    return asked;
  };
  put(0);
  const few = put(1);
  for (let n = 2; n < 60; n++) put(n);
  assert.equal(put(60), few);
  // written by another process, and one frame written over by this one: both are counted
  fs.writeFileSync(bakedFramePath(dir, name(61))!, new Uint8Array(5000));
  assert.ok(putBakedFrame(dir, name(0), new Uint8Array(3000)));
  assert.equal(pruneBakedFrames(dir, 1e9).bytes, 60 * 1000 + 5000 + 3000);
});

test('a frame left on its way by a writer that stopped goes when the folder is kept, one being written stays', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-baked-'));
  const name = `${'1'.padStart(32, '0')}.rgba.z`;
  putBakedFrame(dir, name, new Uint8Array(1000));
  const folder = path.join(dir, 'out', 'baked', 'engine');
  const left = path.join(folder, `${name}.1.a.part`);
  const writing = path.join(folder, `${name}.1.b.part`);
  fs.writeFileSync(left, new Uint8Array(1000));
  fs.writeFileSync(writing, new Uint8Array(1000));
  const long = new Date(Date.now() - 10 * 60_000);
  fs.utimesSync(left, long, long);
  pruneBakedFrames(dir, 1e9);
  assert.deepEqual(fs.readdirSync(folder).sort(), [name, `${name}.1.b.part`]);
});

test("the stamp follows the files a frame names, not the project's others", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-stamp-'));
  fs.mkdirSync(path.join(dir, 'media'));
  fs.writeFileSync(path.join(dir, 'media', 'clip.mp4'), 'a');
  const a = bakedStamp(dir);
  fs.writeFileSync(path.join(dir, 'notes.md'), 'x');
  await sleep(1100);
  assert.equal(bakedStamp(dir), a);
  fs.writeFileSync(path.join(dir, 'media', 'clip.mp4'), 'bb');
  await sleep(1100);
  assert.notEqual(bakedStamp(dir), a);
});

test('stamped for the files a composition names, one replaced changes its own version alone, a font the stamp', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-stamp-'));
  fs.mkdirSync(path.join(dir, 'media', 'seq'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'clip.mp4'), 'a');
  fs.writeFileSync(path.join(dir, 'media', 'seq', '0001.png'), 'a');
  const named = ['media/clip.mp4', 'media/seq/{n}.png'];
  const a = namedStamp(dir, named);
  assert.deepEqual(Object.keys(a.files), named);
  // another file in media, added or changed: all the same
  fs.writeFileSync(path.join(dir, 'media', 'other.mp4'), 'x');
  assert.deepEqual(namedStamp(dir, named), a);
  // a frame of the sequence it names, replaced
  fs.writeFileSync(path.join(dir, 'media', 'seq', '0001.png'), 'bb');
  const b = namedStamp(dir, named);
  assert.notEqual(b.files['media/seq/{n}.png'], a.files['media/seq/{n}.png']);
  assert.equal(b.files['media/clip.mp4'], a.files['media/clip.mp4']);
  // the clip it names, replaced at once (a copy still going on changes it again within the second): never a version
  // from before
  fs.writeFileSync(path.join(dir, 'media', 'clip.mp4'), 'bb');
  const c = namedStamp(dir, named);
  assert.notEqual(c.files['media/clip.mp4'], b.files['media/clip.mp4']);
  assert.equal(c.stamp, a.stamp);
  // any frame may be set in a font of the project's
  fs.mkdirSync(path.join(dir, 'fonts'));
  fs.writeFileSync(path.join(dir, 'fonts', 'own.ttf'), 'a');
  assert.notEqual(namedStamp(dir, named).stamp, a.stamp);
  // a name outside the project is not read
  assert.deepEqual(namedStamp(dir, [...named, '../outside.mp4']), namedStamp(dir, named));
});

test('another process can grow a frame before its watch event reaches the next PUT', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-burst-'));
  const out = path.join(dir, 'out');
  const name = (c: string) => c.repeat(32) + '.rgba.z';
  const file = (c: string) => bakedFramePath(dir, name(c))!;
  const limit = 256 * 2 ** 20;
  fs.mkdirSync(path.dirname(file('c')), { recursive: true });
  noteHeld(out, 'footage', cacheTotal(out));
  fs.writeFileSync(file('c'), 'c');
  fs.utimesSync(file('c'), new Date(1), new Date(1));
  const stat = fs.statSync;
  t.mock.method(fs, 'statSync', (p: string, ...args: unknown[]) => {
    const s = Reflect.apply(stat, fs, [p, ...args]);
    if (s && p === file('c')) s.size = limit - 10;
    return s;
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.ok(putBakedFrame(dir, name('a'), Buffer.from('abc')));
  execFileSync(process.execPath, ['-e', "require('fs').appendFileSync(process.argv[1],'1234567890')", file('a')], { windowsHide: true });
  assert.ok(putBakedFrame(dir, name('b'), Buffer.from('x')));
  assert.equal(fs.existsSync(file('c')), false);
  assert.equal(fs.readFileSync(file('a'), 'utf8'), 'abc1234567890');
  assert.equal(fs.readFileSync(file('b'), 'utf8'), 'x');
  assert.equal(within(out, 'pages', limit * 2, cacheTotal(out) + limit * 2), limit * 2 - 14);
});

test('a readback with an owed page never fills the composition cache, even when bytes arrived', async () => {
  const { files, b, asked } = world(new Map(), true);
  for (let f = 0; f < 10; f++) b.played(f, rate, 0, true);
  b.rest(0, rate);
  await sleep(900);
  assert.ok(asked.includes('key'));
  assert.ok(!asked.includes('encode'));
  assert.equal(files.size, 0);
  assert.equal(await b.show({ frame: 0, rate }), false);
  b.stop();
});

test('a stopped or replaced preview cannot show a late file, and the next playback still hits', async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  const at = { frame: 0, rate: { num: 1, den: 1 } };
  for (const cancel of ['stop', 'forget'] as const) {
    let resume!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => {
      resume = r;
    });
    const pending = new Promise<void>((r) => {
      started = r;
    });
    let reads = 0,
      shows = 0;
    globalThis.fetch = async (u) => {
      if (String(u).includes('stamp')) return Response.json({ stamp: 's' });
      if (++reads === 2) {
        started();
        await gate;
      }
      return new Response(new Uint8Array([1]));
    };
    const b = baker(
      async (q) => {
        if (q.op === 'meta') return { answer: { width: 1, height: 1, frames: 1 } };
        if (q.op === 'key') return { answer: { key: 'a'.repeat(32) } };
        if (q.op === 'show') shows++;
        return { answer: {} };
      },
      async () => {
        throw Error('unexpected capture');
      },
      'http://localhost/',
      'web-preview-v1:',
    );
    const warm = async () => {
      b.played(0, at.rate, 1, true);
      b.rest(0, at.rate);
      await sleep(900);
    };
    await warm();
    assert.equal(await b.show(at), true);
    const late = b.show(at);
    await pending;
    b[cancel]();
    resume();
    assert.equal(await late, false);
    assert.equal(shows, 1);
    if (cancel === 'forget') await warm();
    assert.equal(await b.show(at), true);
    assert.equal(shows, 2);
    b.forget();
  }
});

test('a GET-like 200 carrying previous bytes cannot acknowledge a write', async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  const { b } = world();
  const read = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async (u, init) => {
    if (init?.method !== 'PUT') return read(u, init);
    attempts++;
    return new Response(new Uint8Array([9]), { status: 200 });
  };
  b.played(0, rate, 10, true);
  b.rest(0, rate);
  await sleep(900);
  assert.equal(attempts, 1);
  assert.equal(await b.show({ frame: 0, rate }), false);
  b.forget();
});

/** A preview whose bake is stopped inside `hold` (a keep, or the lookup of a frame kept before) while the document
 * changes, and then goes on. What the engine draws is the picture's first byte. */
async function changedDuring(hold: 'PUT' | 'lookup', kept = new Map<string, Uint8Array>()) {
  let go!: () => void, reached!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  const there = new Promise<void>((r) => (reached = r));
  let first = true;
  const stopHere = async () => {
    if (!first) return;
    first = false;
    reached();
    await gate;
  };
  const w = world(kept, false, undefined, hold === 'lookup' ? stopHere : undefined);
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    const res = await real(u, init);
    if (init?.method === hold) await stopHere();
    return res;
  };
  w.b.played(0, rate, 9, true);
  w.b.rest(0, rate);
  await there;
  w.b.forget();
  go();
  await sleep(50);
  return w;
}

test('a frame kept as the document changed is never shown for the new one (F6)', async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  const { b, files, shown } = await changedDuring('PUT');
  // the old picture stays under its own key, taken before it was drawn; the new document has baked nothing yet
  assert.deepEqual([...files.keys()], [`${'0'.repeat(32)}.rgba.z`]);
  assert.equal(await b.show({ frame: 0, rate }), false);
  assert.deepEqual(shown, []);
  b.forget();
});

test('a frame found kept as the document changed is never shown for the new one (F6)', async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  const { b, shown } = await changedDuring('lookup', new Map([[`${'0'.repeat(32)}.rgba.z`, new Uint8Array([7, 0])]]));
  assert.equal(await b.show({ frame: 0, rate }), false);
  assert.deepEqual(shown, []);
  b.forget();
});

test('a frame read back or packed as the document changed is not kept (F6)', async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  for (const during of ['pixels', 'encode'] as const) {
    const { files } = world();
    let puts = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (u, init) => {
      if (init?.method === 'PUT') puts++;
      return real(u, init);
    };
    let changed = false;
    const change = () => {
      changed = true;
      b.forget();
    };
    const b = baker(
      async (q, bytes) => {
        if (q.op === 'meta') return { answer: { width: 2, height: 1, frames: 1 } };
        if (q.op === 'key') return { answer: { key: 'a'.repeat(32) } };
        if (q.op === 'encode' && during === 'encode') change();
        return { answer: {}, bytes };
      },
      async () => {
        if (during === 'pixels') change();
        return { answer: { width: 2, height: 1, pages: [] }, bytes: new Uint8Array(8) };
      },
      'http://stage/',
    );
    b.played(0, rate, 9, true);
    b.rest(0, rate);
    await sleep(700);
    assert.deepEqual([changed, puts, files.size], [true, 0, 0], during);
  }
});
