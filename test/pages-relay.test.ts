// The page server's relay (server/pages.ts): asks go to the page server one at a time, framed as `moga-gpu --pages`
// reads them, and each framed answer comes back whole; a page server that stops fails the ask waiting on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frame, PAGE_IDLE_MS, pageServer, projectPages, releaseIdlePages, stoppedWhy } from '../server/pages.ts';

// a stand-in page server: for each ask, a frame of its pages' keys and one byte per page
const STAND_IN = `
let buf = Buffer.alloc(0);
process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  for (;;) {
    if (buf.length < 4) return;
    const n = buf.readUInt32LE(0);
    if (buf.length < 8 + n) return;
    const m = buf.readUInt32LE(4 + n);
    if (buf.length < 8 + n + m) return;
    const ask = JSON.parse(buf.subarray(4, 4 + n).toString());
    buf = buf.subarray(8 + n + m);
    if (ask.stop) process.exit(3);
    const keys = ask.pages.map((p) => p.key);
    const j = Buffer.from(JSON.stringify({ pages: keys, errors: [] }));
    const out = Buffer.alloc(8 + j.length + keys.length);
    out.writeUInt32LE(j.length, 0);
    j.copy(out, 4);
    out.writeUInt32LE(keys.length, 4 + j.length);
    out.fill(7, 8 + j.length);
    // in two writes, so an answer comes in pieces
    process.stdout.write(out.subarray(0, 5));
    setTimeout(() => process.stdout.write(out.subarray(5)), 5);
  }
});`;

const read = (b: Buffer) => {
  const n = b.readUInt32LE(0);
  return { json: JSON.parse(b.subarray(4, 4 + n).toString()), bytes: b.subarray(8 + n) };
};

test('the relay frames asks for the page server and hands back its answers whole, in order', async () => {
  const s = pageServer(process.execPath, ['-e', STAND_IN], process.cwd());
  try {
    const [a, b] = await Promise.all([s.ask({ pages: [{ key: 'a.html#0' }] }), s.ask({ pages: [{ key: 'b.html#0' }, { key: 'b.html#1' }] })]);
    assert.deepEqual(read(a).json.pages, ['a.html#0']);
    assert.deepEqual([...read(a).bytes], [7]);
    assert.deepEqual(read(b).json.pages, ['b.html#0', 'b.html#1']);
    assert.equal(read(b).bytes.length, 2);
    // a page server that stops fails its ask, and the next ask starts it again
    await assert.rejects(s.ask({ stop: true, pages: [] }), /page server stopped \(3\)/);
    assert.deepEqual(read(await s.ask({ pages: [{ key: 'c.html#0' }] })).json.pages, ['c.html#0']);
  } finally {
    await s.close();
  }
});

test('a page server that says nothing is ended, and the next ask starts another', async () => {
  // stuck on what it is told to be, answering late even once it is told to end
  const stuck =
    `${STAND_IN.replace('if (ask.stop) process.exit(3);', "if (ask.stop) { process.on('SIGTERM', () => {}); setTimeout(() => process.exit(0), 400); }")}`.replace(
      'setTimeout(() => process.stdout.write(out.subarray(5)), 5);',
      'setTimeout(() => process.stdout.write(out.subarray(5)), ask.stop ? 300 : 5);',
    );
  const s = pageServer(process.execPath, ['-e', stuck], process.cwd(), undefined, 200);
  try {
    // its process starts within the limit or not: only the ask after the stuck one matters
    const first = s.ask({ stop: true, pages: [{ key: 'old.html#0' }] });
    const next = s.ask({ pages: [{ key: 'c.html#0' }] }).catch(() => s.ask({ pages: [{ key: 'c.html#0' }] }));
    await assert.rejects(first, /did not answer in 0\.2 s/);
    assert.deepEqual(read(await next).json.pages, ['c.html#0']);
  } finally {
    await s.close();
  }
});

test('a framed message is its JSON and its bytes, each after its length', () => {
  const b = frame({ error: 'x' }, new Uint8Array([1, 2]));
  assert.deepEqual(read(b).json, { error: 'x' });
  assert.deepEqual([...read(b).bytes], [1, 2]);
});

test('a page server that cannot start says why: a missing libcef.dll by name, where Windows says nothing else (#1548)', () => {
  // STATUS_DLL_NOT_FOUND, as Node reports a Windows exit either way round; the process wrote nothing
  for (const code of [0xc0000135, -1073741515]) assert.match(stoppedWhy(code, '', 'win32'), /libcef\.dll was not found.*MOGA_CEF_PATH/);
  // on Linux the loader names the library itself
  const linux = 'moga-gpu: error while loading shared libraries: libcef.so: cannot open shared object file: No such file or directory\n';
  assert.equal(stoppedWhy(127, linux, 'linux'), `the page server stopped (127): ${linux.trim()}`);
  assert.equal(stoppedWhy(3, '', 'win32'), 'the page server stopped (3): ');
});

test('a page server is told to stop (its stdin closed) and given time to end, and killed if it does not', async () => {
  // one that ends when told: closed before the kill would come
  const told = pageServer(process.execPath, ['-e', `${STAND_IN}\nprocess.stdin.on('end', () => setTimeout(() => process.exit(0), 300));`], process.cwd());
  await told.ask({ pages: [{ key: 'a.html#0' }] });
  let began = Date.now();
  await told.close();
  const ms = Date.now() - began;
  assert.ok(ms >= 250 && ms < 1500, `ended when told, in ${ms} ms`);
  // one that does not: killed once its time is up
  const deaf = pageServer(process.execPath, ['-e', `${STAND_IN}\nprocess.stdin.on('end', () => setInterval(() => {}, 1000));`], process.cwd());
  await deaf.ask({ pages: [{ key: 'a.html#0' }] });
  began = Date.now();
  await deaf.close();
  assert.ok(Date.now() - began >= 1900, 'killed only after its time to stop');
  // closing one never started, or closed already, is done at once
  await deaf.close();
});

test('page server monkey keeps every queued ask alive and releases only after a full idle interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let starts = 0,
    stops = 0,
    seed = 2339;
  const pending: Array<() => void> = [];
  const s = releaseIdlePages(() => {
    const id = ++starts;
    return {
      ask: () => new Promise<Buffer>((resolve) => pending.push(() => resolve(Buffer.of(id)))),
      async close() {
        assert.equal(pending.length, 0);
        stops++;
      },
    };
  });
  for (let i = 0; i < 100; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const asks = Array.from({ length: 1 + (seed % 5) }, () => s.ask({}));
    const id = starts;
    assert.equal(starts, stops + 1);
    for (const ask of asks) {
      t.mock.timers.tick(PAGE_IDLE_MS * 2);
      assert.equal(stops, id - 1);
      pending.shift()!();
      assert.equal((await ask)[0], id);
    }
    t.mock.timers.tick(PAGE_IDLE_MS - 1);
    assert.equal(stops, id - 1);
    if (seed & 256) {
      t.mock.timers.tick(1);
      assert.equal(stops, id);
    }
  }
  await s.close();
  assert.equal(stops, starts);
  await assert.rejects(s.ask({}), /closed/);
});

test('a retired page server may finish after its replacement answers and shutdown waits for both', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let finish!: () => void;
  const retired = new Promise<void>((resolve) => (finish = resolve));
  let started = 0;
  const s = releaseIdlePages(() => {
    const id = ++started;
    return {
      ask: async () => Buffer.of(id),
      close: () => (id === 1 ? retired : Promise.resolve()),
    };
  });
  assert.equal((await s.ask({}))[0], 1);
  t.mock.timers.tick(PAGE_IDLE_MS);
  assert.equal((await s.ask({}))[0], 2);
  let done = false;
  const closed = s.close().then(() => (done = true));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(done, false);
  finish();
  await closed;
  assert.equal(done, true);
});

test('closing the project cancels a waiting page and prevents queued requests from launching another process', async () => {
  const s = pageServer(process.execPath, ['-e', 'process.stdin.resume()'], process.cwd());
  const requests = [s.ask({}), s.ask({})].map((ask) => assert.rejects(ask, /closed/));
  await new Promise<void>((resolve) => setImmediate(resolve));
  await s.close();
  await Promise.all(requests);
});

// a stand-in that answers in parts: each page of the ask in a message of its own, a while apart, until told to stop
const IN_PARTS = `
let buf = Buffer.alloc(0);
let ask, at = 0, queue = [];
const say = (json, bytes = Buffer.alloc(0)) => {
  const j = Buffer.from(JSON.stringify(json));
  const head = Buffer.alloc(4), mid = Buffer.alloc(4);
  head.writeUInt32LE(j.length); mid.writeUInt32LE(bytes.length);
  process.stdout.write(Buffer.concat([head, j, mid, bytes]));
};
const step = () => {
  if (!ask) {
    ask = queue.shift(); at = 0;
    if (!ask) return;
    if (ask.stop) { ask = undefined; return step(); }
    if (!ask.gone) { say({ pages: ask.pages, errors: [] }); ask = undefined; return step(); }
  }
  if (at === ask.dies) process.exit(3);
  if (at === ask.pages.length || queue.length) { say({ pages: [], errors: [], last: true }); ask = undefined; return step(); }
  say({ pages: [ask.pages[at]], errors: [] }, Buffer.from([at++]));
  setTimeout(step, ask.each);
};
process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4 && buf.length >= 8 + buf.readUInt32LE(0)) {
    const n = buf.readUInt32LE(0);
    queue.push(JSON.parse(buf.subarray(4, 4 + n).toString()));
    buf = buf.subarray(8 + n);
    if (!ask) step();
  }
});`;

/** Any order of asks in parts and whole ones, heard to their end, left at any time or cut off by a page server that
 * stops: each hears its own pages in order and nobody else's, nothing once it left, and the next is answered. */
test('page asks answered in parts, left and cut off in any order, never hear another ask', async () => {
  let seed = 2643;
  const r = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const s = pageServer(process.execPath, ['-e', IN_PARTS], process.cwd());
  const seen = { heard: 0, left: 0, cut: 0, whole: 0 };
  try {
    for (let round = 0; round < 40; round++) {
      const asks = Array.from({ length: 1 + r(3) }, async (_, n) => {
        const pages = Array.from({ length: 1 + r(8) }, (_, i) => `${round}.${n}#${i}`);
        if (r(4) === 0) {
          const { json } = read(await s.ask({ pages }));
          assert.deepEqual(json.pages, pages);
          seen.whole++;
          return;
        }
        const leaves = r(3) === 0 ? r(pages.length + 1) : -1;
        const dies = r(8) === 0 ? r(pages.length + 1) : -1;
        const left = new AbortController();
        const heard: string[] = [];
        const part = (b: Buffer) => {
          assert.ok(!left.signal.aborted, 'told after it left');
          heard.push(...read(b).json.pages);
          if (heard.length === leaves) left.abort();
        };
        if (leaves === 0) left.abort();
        const end = await s.ask({ pages, gone: [1], each: r(4), dies }, { part, left: left.signal }).then(
          (b) => read(b).json,
          (e: Error) => e.message,
        );
        assert.deepEqual(heard, pages.slice(0, heard.length));
        if (left.signal.aborted) seen.left++;
        else if (dies >= 0) {
          assert.match(end, /page server stopped \(3\)/);
          assert.equal(heard.length, dies);
          seen.cut++;
        } else {
          assert.equal(end.last, true);
          assert.equal(heard.length, pages.length);
          seen.heard++;
        }
      });
      await Promise.all(asks);
    }
  } finally {
    await s.close();
  }
  assert.ok(seen.heard > 10 && seen.left > 5 && seen.cut > 2 && seen.whole > 5, JSON.stringify(seen));
});

// a stand-in that takes its time to say what a page draws (`parts`), until told to stop, and draws pages at once
const TAKES_LONG = IN_PARTS.replace(
  'if (!ask.gone)',
  `if (ask.parts) {
      const mine = ask;
      const end = Date.now() + mine.each;
      const wait = () => {
        if (!queue.length && Date.now() < end) return setTimeout(wait, 1);
        say(queue.length ? { error: 'left' } : { parts: mine.parts });
        ask = undefined;
        step();
      };
      return wait();
    }
    if (!ask.gone)`,
);

/** People point at place after place while the preview draws: whatever order asks come, leave and end in, the preview's
 * pages never wait for them, the last place asked answers for itself, and the ones before it are let go at once. */
test('the preview draws while pages are asked what they draw, and a newer ask does not wait for the one it replaces', async () => {
  let seed = 3247;
  const r = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const pages = projectPages(() => pageServer(process.execPath, ['-e', TAKES_LONG], process.cwd()));
  const LONG = 60_000; // longer than the test: waited for by nobody
  try {
    let asking: { left: AbortController; answer: Promise<unknown> } | undefined;
    for (let i = 0; i < 60; i++) {
      asking?.left.abort();
      const last = asking?.answer;
      const left = new AbortController();
      const long = r(3) > 0;
      const answer = pages.asked.ask({ parts: [i], each: long ? LONG : r(4) }, { part() {}, left: left.signal }).then(
        (b) => read(b).json,
        (e: Error) => ({ error: e.message }),
      );
      for (let n = r(3); n > 0; n--) assert.deepEqual(read(await pages.draws.ask({ pages: [`${i}.${n}`] })).json.pages, [`${i}.${n}`]);
      await last;
      if (!long) assert.deepEqual(await answer, { parts: [i] });
      asking = { left, answer };
    }
    asking!.left.abort();
    await asking!.answer;
  } finally {
    await pages.close();
  }
});

test('an ask in parts is timed out by silence, not by how long all its parts take', async () => {
  const s = pageServer(process.execPath, ['-e', IN_PARTS], process.cwd(), undefined, 1500);
  try {
    let heard = 0;
    const pages = Array.from({ length: 5 }, (_, i) => `a#${i}`);
    await s.ask({ pages, gone: [1], each: 500 }, { part: () => heard++ });
    assert.equal(heard, 5);
  } finally {
    await s.close();
  }
});
