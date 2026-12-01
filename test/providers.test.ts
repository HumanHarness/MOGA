// Bring-your-own-key model services (agent/providers.ts): a key the service refuses is not kept; one it accepts makes
// the api engine ready, with the key itself never listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.OPENCODE_GO_API_KEY;
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('a refused key is not kept; an accepted one readies the api engine', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/v1/models');
    const ok = new Headers(init.headers).get('authorization') === 'Bearer good';
    return ok ? Response.json({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }) : new Response('{}', { status: 401 });
  });
  assert.equal((await run('list_engines', {})).find((e: { id: string }) => e.id === 'api').ok, false);
  await assert.rejects(run('set_provider', { provider: 'deepseek', key: 'bad' }), /不认这个 key/);
  assert.equal((await run('list_providers', {})).providers.find((p: { id: string }) => p.id === 'deepseek').hasKey, false);
  const r = await run('set_provider', { provider: 'deepseek', key: 'good' });
  assert.deepEqual(r, { provider: 'deepseek', model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], ready: true });
  const listed = await run('list_providers', {});
  assert.equal(listed.active, 'deepseek');
  assert.ok(!JSON.stringify(listed).includes('good'));
  const api = (await run('list_engines', {})).find((e: { id: string }) => e.id === 'api');
  assert.deepEqual([api.ok, api.label], [true, 'DeepSeek · deepseek-chat']);
  assert.equal((await run('new_chat', {})).engine, 'api');
});
