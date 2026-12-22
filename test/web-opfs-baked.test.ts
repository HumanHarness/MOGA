import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeFrame } from '../ops/preview-rgba.ts';
import { answered, askApp, askVia, keepFrame, viaApp } from '../runtime/app-fetch.ts';
import { answerFrame, fromHost, keepsFrames } from '../studio/features/stage-frames.ts';
import { validFrame, writeWithFrameEviction } from '../web/src/opfs-baked.ts';

test('quota retries once, discarding only a bounded set of regenerable frames of this project', async () => {
  const deleted: string[] = [],
    discarded: string[] = [];
  const name = (n: number) => n.toString(16).padStart(32, '0') + '.rgba.z';
  const folder = 'home/.moga/projects/card';
  const pages = folder + '/out/baked/pages/';
  const dir = (prefix: string): unknown => ({
    getDirectoryHandle: async (part: string) => dir(prefix + part + '/'),
    async *[Symbol.asyncIterator]() {
      yield [name(1), { kind: 'directory' }];
      for (const file of ['original.mov', 'moga.json', 'history', ...Array.from({ length: 90 }, (_, i) => name(i + 2))]) yield [file, { kind: 'file' }];
    },
    removeEntry: async (file: string) => {
      deleted.push(prefix + file);
    },
  });
  const root = dir('') as FileSystemDirectoryHandle;
  const quota = new DOMException('full', 'QuotaExceededError');
  let tries = 0;
  const write = (path: string, failures: number, err: Error = quota) =>
    writeWithFrameEviction(
      root,
      folder,
      path,
      async () => {
        if (++tries <= failures) throw err;
      },
      (p) => p === pages + name(2),
      (p) => discarded.push(p),
    );
  assert.ok(await write(folder + '/moga.json', 1));
  assert.equal(tries, 2);
  assert.deepEqual(
    deleted,
    Array.from({ length: 8 }, (_, i) => pages + name(i + 3)),
  );
  assert.deepEqual(discarded, deleted);
  for (const path of ['history/log', 'media/clip.mov', 'nested/out/baked/pages/' + name(9), 'moga.json']) {
    tries = 0;
    await assert.rejects(write(folder + '/' + path, 2), { name: 'QuotaExceededError' });
    assert.equal(tries, 2);
  }
  tries = 0;
  assert.equal(await write(pages + name(3), 2), false);
  assert.equal(discarded.at(-1), pages + name(3));
  assert.ok(!deleted.slice(-8).includes(pages + name(3)));
  tries = 0;
  const count = deleted.length;
  await assert.rejects(write(folder + '/moga.json', 1, new Error('permission denied')), /permission denied/);
  assert.equal(deleted.length, count);
});

test('a full disk with no frame to free is written to once: a document is refused, a frame is dropped', async () => {
  const folder = 'home/.moga/projects/card';
  const frame = folder + '/out/baked/engine/' + '1'.repeat(32) + '.rgba.z';
  const dir = (files: string[]): unknown => ({
    getDirectoryHandle: async () => dir(files),
    async *[Symbol.asyncIterator]() {
      for (const file of files) yield [file, { kind: 'file' }];
    },
    removeEntry: async () => assert.fail('nothing here may be removed'),
  });
  const missing = { getDirectoryHandle: () => Promise.reject(new DOMException('no folder', 'NotFoundError')) };
  for (const root of [missing, dir([]), dir(['original.mov', '2'.repeat(32) + '.rgba.z'])]) {
    let tries = 0;
    const discarded: string[] = [];
    const write = (path: string) =>
      writeWithFrameEviction(
        root as FileSystemDirectoryHandle,
        folder,
        path,
        async () => {
          tries++;
          throw new DOMException('full', 'QuotaExceededError');
        },
        (p) => p.includes('2'.repeat(32)),
        (p) => discarded.push(p),
      );
    await assert.rejects(write(folder + '/moga.json'), { name: 'QuotaExceededError' });
    assert.equal(tries, 1);
    assert.deepEqual(discarded, []);
    assert.equal(await write(frame), false);
    assert.equal(tries, 2);
    assert.deepEqual(discarded, [frame]);
  }
});

test('only a whole MOG2 frame of the current project is kept, and an old GET is no receipt', async (t) => {
  const file = '1'.repeat(32) + '.rgba.z';
  const bytes = await encodeFrame(file, Buffer.alloc(4096), 32);
  assert.ok(await validFrame(file, bytes));
  assert.ok(!(await validFrame('2'.repeat(32) + '.rgba.z', bytes)));
  assert.ok(!(await validFrame(file, bytes.subarray(0, -1))));
  const server = 'https://example.test/p/p0123456789';
  const writes: string[] = [];
  const answers = [new Response(new Uint8Array([9, 8, 7])), new Response(null, { status: 507 }), new Response(null, { status: 204 })];
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
    askVia(null);
  });
  globalThis.fetch = async (url, init) => {
    assert.equal(init?.method, 'PUT');
    assert.deepEqual(Buffer.from(init.body as Uint8Array), bytes);
    writes.push(String(url));
    return answers[writes.length - 1]!;
  };
  const asked: string[] = [];
  askVia((m) => {
    asked.push(m.type);
    if (m.type === 'fetch') answered({ id: m.id, status: 200, data: 'CQgH' });
    else answerFrame(m, server, answered);
  });
  const refused = ['../baked/pages/' + file, 'baked/pages/' + file + '?x', 'baked/engine/%2e%2e/' + file, 'media/' + file, 'https://elsewhere.test/' + file];
  for (const url of refused) {
    assert.equal((await keepFrame(url, bytes, 1)).status, 403);
    // the host does not take the stage's word for it
    let status = 0;
    answerFrame({ id: 1, url, data: bytes.toString('base64') }, server, (r) => (status = r.status));
    assert.equal(status, 403);
  }
  assert.deepEqual(asked, []);
  const engine = 'baked/engine/' + file,
    pages = 'baked/pages/' + file;
  assert.equal((await keepFrame(engine, new Uint8Array([1]), 1)).status, 400);
  assert.deepEqual(writes, []);
  assert.equal((await keepFrame(engine, bytes, 1)).status, 507, 'a 200 with the previous bytes');
  assert.equal((await keepFrame(engine, bytes, 1)).status, 507, 'storage is full');
  assert.equal((await keepFrame(pages, bytes, 1)).status, 204);
  assert.deepEqual(writes, [`${server}/${engine}`, `${server}/${engine}`, `${server}/${pages}`]);
  assert.deepEqual(new Uint8Array(await (await askApp(engine)).arrayBuffer()), new Uint8Array([9, 8, 7]));
});

test('at most four frames are written at once', async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  const open: ((r: Response) => void)[] = [];
  globalThis.fetch = () => new Promise((ok) => open.push(ok));
  const file = '1'.repeat(32) + '.rgba.z';
  const data = (await encodeFrame(file, Buffer.alloc(4096), 32)).toString('base64');
  const said: number[] = [];
  const keep = (id: number) => answerFrame({ id, url: 'baked/engine/' + file, data }, '', (r) => said.push(r.status));
  for (let i = 1; i <= 5; i++) keep(i);
  assert.equal(open.length, 4);
  assert.deepEqual(said, [429]);
  for (const ok of open.splice(0)) ok(new Response(null, { status: 204 }));
  await new Promise((r) => setTimeout(r));
  assert.deepEqual(said, [429, 204, 204, 204, 204]);
  keep(6);
  assert.equal(open.length, 1);
  open[0]!(new Response(null, { status: 204 }));
});

test('a frame is taken only from the view, project and load it was baked for, never from a market package', () => {
  assert.ok(keepsFrames({ tsx: 'a' }, null));
  assert.ok(!keepsFrames({ tsx: 'a', package: '@moga/x' }, null));
  assert.ok(!keepsFrames({ tsx: 'a' }, 'refs/a.mp4'));
  assert.ok(!keepsFrames({ doc: '' }, null));
  const view = {},
    host = { server: '/p/one', seq: 1, view };
  const now = { source: view, server: '/p/one', seq: 1, loadSeq: 1 };
  assert.ok(fromHost(host, now));
  assert.ok(!fromHost(null, now));
  assert.ok(!fromHost(host, { ...now, source: {} }));
  assert.ok(!fromHost(host, { ...now, server: '/p/two' }));
  assert.ok(!fromHost(host, { ...now, seq: 2 }));
  assert.ok(!fromHost(host, { ...now, loadSeq: 2 }));
});

test('the stage sends on reads and its own frames only, and no write from a market package', async (t) => {
  t.after(() => askVia(null));
  const asked: { type: string; url: string; range?: string; seq?: number }[] = [];
  askVia((m) => {
    asked.push(m);
    answered({ id: m.id, status: m.type === 'fetch' ? 200 : 204 });
  });
  const frame = 'baked/engine/' + '1'.repeat(32) + '.rgba.z';
  const body = new Uint8Array([1]);
  for (const method of ['POST', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'put']) assert.equal((await viaApp(frame, method, 7, { body })).status, 403, method);
  assert.equal((await viaApp(frame, 'PUT', undefined, { body })).status, 403, 'a market package, or a load not done');
  assert.equal((await viaApp(frame, 'PUT', 7, { body: 'text' })).status, 403);
  assert.equal((await viaApp(frame, 'PUT', 7)).status, 403);
  assert.equal((await viaApp(frame, 'PUT', 7, { body: { byteLength: 1 } })).status, 403);
  assert.equal((await keepFrame(frame, new Uint8Array(64 * 2 ** 20 + 1), 7)).status, 403, 'past the largest frame');
  assert.deepEqual(asked, []);
  assert.equal((await viaApp('media/a.mp4', 'GET', undefined, { headers: { range: 'bytes=0-9' } })).status, 200);
  assert.equal((await viaApp(frame, 'PUT', 7, { body })).status, 204);
  assert.deepEqual(
    asked.map(({ type, url, range, seq }) => [type, url, range, seq]),
    [
      ['fetch', 'media/a.mp4', 'bytes=0-9', undefined],
      ['keepFrame', frame, undefined, 7],
    ],
  );
});
