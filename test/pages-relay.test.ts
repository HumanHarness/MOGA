// The page server's relay (server/pages.ts): asks go to the page server one at a time, framed as `moga-gpu --pages`
// reads them, and each framed answer comes back whole; a page server that stops fails the ask waiting on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frame, pageServer, stoppedWhy } from '../server/pages.ts';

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
