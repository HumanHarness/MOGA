import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { engineDownload } from '../ops/engine-download.ts';
import { answerEngine } from '../runtime/stage-engine-wasm.ts';

const path = '/engine/012345abcdef/moga_gpu_bg.wasm';
const digest = createHash('sha256').update('engine').digest('hex');

test('concurrent startup, preview and reopen share a verified build, evicting a previous version', async (t) => {
  const files = new Map<string, Response>();
  const cache = {
    match: async (key: string) => files.get(key)?.clone(),
    put: async (key: string, response: Response) => files.set(key, response),
    delete: async (key: string | Request) => files.delete(typeof key === 'string' ? key : new URL(key.url).pathname),
    keys: async () => Array.from(files.keys(), (key) => new Request(new URL(key, 'https://test.invalid'))),
  };
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => cache } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'caches');
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('engine'));
  const get = engineDownload(path, digest);
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a, b);
  assert.deepEqual(await engineDownload(path, digest)(), a);
  assert.equal(fetch.mock.callCount(), 1);
  files.set(path, new Response('broken'));
  assert.deepEqual(await engineDownload(path, digest)(), a);
  assert.equal(fetch.mock.callCount(), 2);
  await engineDownload(path.replace('0123', '1234'), digest)();
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(files.has(path), false);
});

test('temporary errors retry, permanent errors leave the next request free to retry without storage', async (t) => {
  const status = [404, 503, 200];
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('engine', { status: status.shift() }));
  const get = engineDownload(path, digest);
  await assert.rejects(get(), /404/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(new TextDecoder().decode(await get()), 'engine');
  assert.equal(fetch.mock.callCount(), 3);
  await assert.rejects(engineDownload(path, 'wrong')(), /Invalid engine/);
});

test('transferring to a sandbox does not detach the shared bytes', async () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  for (let i = 0; i < 2; i++) {
    const { port1, port2 } = new MessageChannel();
    const received = new Promise<ArrayBuffer>((resolve) => {
      port1.onmessage = ({ data }) => {
        if (data !== 'accepted') resolve(data);
      };
    });
    answerEngine({ ports: [port2], origin: 'null', data: { engineWasm: path } } as unknown as MessageEvent, path, async () => bytes);
    assert.deepEqual(await received, bytes);
    assert.equal(bytes.byteLength, 3);
    port1.close();
  }
});
