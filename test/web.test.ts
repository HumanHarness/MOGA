// The web version's Worker (DP9) relays only the providers it lists, only for its own pages, and passes the key through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { relay } from '../web/worker.ts';

const assets = { fetch: async () => new Response('asset') };

test('the relay refuses unknown providers and other sites', async () => {
  assert.equal((await relay(new Request('https://trymoga.app/relay/evil/x', { method: 'POST' }))).status, 404);
  const other = new Request('https://trymoga.app/relay/opencode-go/chat/completions', { method: 'POST', headers: { origin: 'https://example.com' } });
  assert.equal((await relay(other)).status, 403);
  assert.equal((await relay(new Request('https://trymoga.app/relay/opencode-go/models', { method: 'DELETE' }))).status, 405);
});

test('the relay forwards the key and the body to the provider, and nothing else', async (t) => {
  const seen: { url: string; headers: Headers; body: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    seen.push({ url, headers: new Headers(init.headers), body: new TextDecoder().decode(init.body as ArrayBuffer) });
    return new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'set-cookie': 'x=1' } });
  });
  const res = await relay(
    new Request('https://trymoga.app/relay/opencode-go/chat/completions', {
      method: 'POST',
      headers: { origin: 'https://trymoga.app', authorization: 'Bearer k', cookie: 'secret=1', 'content-type': 'application/json' },
      body: '{"model":"m"}',
    }),
  );
  assert.equal(await res.text(), '{"ok":true}');
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(seen[0].url, 'https://opencode.ai/inference/go/v1/chat/completions');
  assert.equal(seen[0].headers.get('authorization'), 'Bearer k');
  assert.equal(seen[0].headers.get('cookie'), null);
  assert.equal(seen[0].body, '{"model":"m"}');
});

test('pages come from the assets, and www goes to the apex', async () => {
  assert.equal(await (await worker.fetch(new Request('https://trymoga.app/'), { ASSETS: assets })).text(), 'asset');
  const www = await worker.fetch(new Request('https://www.trymoga.app/a?b=1'), { ASSETS: assets });
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://trymoga.app/a?b=1');
});
