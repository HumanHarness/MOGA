// The phone app sends its engine page's plain-http requests (web/src/app-net.ts): a model on the local network, which
// the https page's web view refuses. The page hands each to the app and gets the whole answer back, or an error that
// says to update an app from before it could.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSends, askApp, fetchVia, heardNet, netTo, stopApp } from '../web/src/app-net.ts';

const sent: Record<string, unknown>[] = [];
netTo((m) => sent.push(m as Record<string, unknown>));
const viaApp = fetchVia(askApp, stopApp);

test('only plain-http addresses go to the app', () => {
  assert.equal(appSends('http://192.168.1.20:11434/v1/chat/completions'), true);
  assert.equal(appSends('https://api.deepseek.com/v1/models'), false);
});

test('an app that has not said it can send is never asked, and the error says to update it', async () => {
  await assert.rejects(viaApp('http://192.168.1.20:11434/v1/models'), /192\.168\.1\.20:11434.*更新 App/);
  assert.equal(sent.length, 0);
});

test('the app sends the request and its answer comes back whole; a stop is passed on', async () => {
  heardNet({ can: ['net'] });
  const pending = viaApp('http://192.168.1.20:11434/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"model":"qwen3:8b"}',
  });
  await new Promise((r) => setTimeout(r, 0));
  const ask = sent.at(-1)!;
  assert.equal(ask.method, 'POST');
  assert.equal(ask.url, 'http://192.168.1.20:11434/v1/chat/completions');
  assert.equal(atob(ask.body as string), '{"model":"qwen3:8b"}');
  heardNet({ net: ask.net as number, status: 200, headers: { 'content-type': 'application/json' }, body: btoa('{"ok":true}') });
  const res = await pending;
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  const stop = new AbortController();
  const stopped = viaApp('http://192.168.1.20:11434/v1/models', { signal: stop.signal });
  await new Promise((r) => setTimeout(r, 0));
  const id = sent.at(-1)!.net;
  stop.abort();
  await assert.rejects(stopped, { name: 'AbortError' });
  assert.deepEqual(sent.at(-1), { net: id, close: true });

  const failed = viaApp('http://192.168.1.20:11434/v1/models');
  await new Promise((r) => setTimeout(r, 0));
  heardNet({ net: sent.at(-1)!.net as number, error: 'connection refused' });
  await assert.rejects(failed, /connection refused/);
});
