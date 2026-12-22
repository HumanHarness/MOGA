import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeWithFrameEviction } from '../web/src/opfs-baked.ts';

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

import { encodeFrame } from '../ops/preview-rgba.ts';
import { validFrame } from '../web/src/opfs-baked.ts';
import { answered, askApp, askVia, keepFrame } from '../runtime/app-fetch.ts';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

test('only the current project frame may put MOG2, and an old GET is no receipt', async (t) => {
  const file = '1'.repeat(32) + '.rgba.z';
  const bytes = await encodeFrame(file, Buffer.alloc(4096), 32);
  assert.ok(await validFrame(file, bytes));
  assert.ok(!(await validFrame('2'.repeat(32) + '.rgba.z', bytes)));
  assert.ok(!(await validFrame(file, bytes.subarray(0, -1))));
  const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const src = read('studio/features/stage-asks.ts').replace(/^import .*$/gm, '');
  const writes: string[] = [];
  const server = 'https://example.test/p/p0123456789';
  const host = runInNewContext(stripTypeScriptTypes(src).replaceAll('export ', '') + ';({answerFrame,answerAsk})', {
    base: () => server,
    atob,
    Uint8Array,
    base64: (b: Uint8Array) => Buffer.from(b).toString('base64'),
    fetch: async (url: string, init: RequestInit) => {
      if (!init.method) return new Response(new Uint8Array([9, 8, 7]));
      assert.equal(init.method, 'PUT');
      assert.deepEqual(Buffer.from(init.body as Uint8Array), bytes);
      writes.push(url);
      return writes.length === 1 ? new Response(new Uint8Array([9, 8, 7])) : new Response(null, { status: 204 });
    },
  });
  t.after(() => askVia(null));
  askVia((m) => {
    if (m.type === 'fetch') host.answerAsk(m, answered);
    else host.answerFrame(m, server, answered);
  });
  for (const path of [
    '../baked/pages/' + file,
    'baked/pages/' + file + '?x',
    'baked/engine/%2e%2e/' + file,
    'media/' + file,
    'https://elsewhere.test/' + file,
  ]) {
    assert.equal((await keepFrame(path, bytes, 1)).status, 403);
  }
  const path = 'baked/engine/' + file;
  assert.equal((await keepFrame(path, new Uint8Array([1]), 1)).status, 400);
  assert.equal((await keepFrame(path, bytes, 1)).status, 507);
  assert.equal((await keepFrame('baked/pages/' + file, bytes, 1)).status, 204);
  assert.deepEqual(writes, [server + '/' + path, server + '/baked/pages/' + file]);
  assert.deepEqual(new Uint8Array(await (await askApp(path)).arrayBuffer()), new Uint8Array([9, 8, 7]));
});

test('a replacement view, load, project or market cannot keep a frame or receive a late receipt', () => {
  const src = readFileSync(new URL('../studio/features/preview-stage.ts', import.meta.url), 'utf8');
  const binding = src.slice(src.indexOf('own.frameHost = WEB'), src.indexOf('post({ ...m, tune:'));
  const handler = src.slice(src.indexOf("if (m.type === 'keepFrame'"), src.indexOf("else if (m.type === 'fetch'"));
  let receipts = 0;
  const view = { postMessage: () => receipts++ };
  const own = { web: view, loadSeq: 1, frameHost: null };
  const callbacks: ((r: object) => void)[] = [];
  const server = '/p/one';
  let current = server;
  const { bind, receive } = runInNewContext(stripTypeScriptTypes('({bind(m){' + binding + '}, receive(m,source){' + handler + '}})'), {
    own,
    server,
    WEB: true,
    seq: 1,
    st: () => own,
    asksItself: () => true,
    base: () => current,
    reference: () => null,
    answerFrame: (_m: unknown, _server: string, cb: (r: object) => void) => callbacks.push(cb),
  });
  const message = { type: 'keepFrame', seq: 1 };
  bind({ tsx: 'a', package: {} });
  receive(message, view);
  bind({ tsx: 'a' });
  receive(message, {});
  receive({ ...message, seq: 2 }, view);
  current = '/p/two';
  receive(message, view);
  current = server;
  assert.equal(callbacks.length, 0);
  receive(message, view);
  callbacks[0]!({});
  own.loadSeq++;
  receive(message, view);
  callbacks[0]!({});
  assert.equal(callbacks.length, 1);
  assert.equal(receipts, 1);
});
