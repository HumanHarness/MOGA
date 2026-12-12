// Bring-your-own-key model services (agent/providers.ts): a key the service refuses is not kept; one it accepts makes
// the api engine ready, with the key itself never listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { PROVIDERS, readProviders, writeProviders } from '../agent/providers.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
// keys in this machine's environment would count as set
for (const p of PROVIDERS) if (p.env) delete process.env[p.env];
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

test('list_models reads every model the service offers, in its own shape, and leaves out the ones that do not chat', async (t) => {
  const asked: { url: string; headers: Headers }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    asked.push({ url, headers: new Headers(init.headers) });
    if (url.startsWith('https://openrouter.ai/'))
      return Response.json({ data: [{ id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek: V4.1 Flash' }, { id: 'openai/text-embedding-3-small' }] });
    if (url.startsWith('https://api.anthropic.com/'))
      return url.includes('after_id')
        ? Response.json({ data: [{ id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5' }], has_more: false })
        : Response.json({ data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }], has_more: true, last_id: 'claude-opus-5-5' });
    if (url.startsWith('https://generativelanguage.googleapis.com/'))
      return Response.json({ data: [{ id: 'models/gemini-3-pro' }, { id: 'models/gemini-embedding-2' }] });
    if (url.startsWith('https://api.together.xyz/'))
      return Response.json([
        { id: 'deepseek-ai/DeepSeek-V4.1-Flash', display_name: 'DeepSeek V4.1 Flash', type: 'chat' },
        { id: 'BAAI/bge-large', type: 'embedding' },
      ]);
    if (url.startsWith('http://localhost:11434/')) throw new TypeError('fetch failed');
    return new Response('{}', { status: 404 });
  });
  // OpenRouter's catalogue answers without a key
  const or = await run('list_models', { provider: 'openrouter' });
  assert.deepEqual(or.models, [{ id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek: V4.1 Flash' }]);
  assert.equal(or.live, true);
  // Anthropic: its own headers, every page
  const an = await run('list_models', { provider: 'anthropic', key: 'sk-ant' });
  assert.deepEqual(
    an.models.map((m: { id: string }) => m.id),
    ['claude-opus-5-5', 'claude-haiku-5-5'],
  );
  const a = asked.find((x) => x.url.startsWith('https://api.anthropic.com/'))!;
  assert.deepEqual([a.headers.get('x-api-key'), a.headers.get('anthropic-version'), a.headers.get('authorization')], ['sk-ant', '2023-06-01', null]);
  // Gemini's ids lose their models/ prefix; a key from the environment is used when none is saved
  process.env.GEMINI_API_KEY = 'env-key';
  const ge = await run('list_models', { provider: 'gemini' });
  delete process.env.GEMINI_API_KEY;
  assert.deepEqual(ge.models, [{ id: 'gemini-3-pro' }]);
  assert.equal(asked.at(-1)!.headers.get('authorization'), 'Bearer env-key');
  // a bare list with types; and words narrow it
  const to = await run('list_models', { provider: 'together', key: 'k', q: 'v4.1 flash' });
  assert.deepEqual(to.models, [{ id: 'deepseek-ai/DeepSeek-V4.1-Flash', name: 'DeepSeek V4.1 Flash' }]);
  // no key: the suggested models; a local server that is not running: the same
  assert.equal((await run('list_models', { provider: 'mistral' })).live, false);
  assert.deepEqual(await run('list_models', { provider: 'ollama' }), { provider: 'ollama', live: false, model: null, models: [] });
});

test('list_agent_models: every service with a key and its models, on a key; a conversation answers with the one picked', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('https://openrouter.ai/'))
      return Response.json({ data: [{ id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek: V4.1 Flash' }, { id: 'openai/gpt-5.5' }] });
    if (url.startsWith('https://opencode.ai/')) return Response.json({ data: [{ id: 'deepseek-v4.1-flash' }, { id: 'glm-5.3' }] });
    if (url.startsWith('http://localhost:')) throw new TypeError('fetch failed');
    return new Response('{}', { status: 404 });
  });
  process.env.OPENROUTER_API_KEY = 'or-key';
  process.env.OPENCODE_GO_API_KEY = 'go-key';
  try {
    const { groups } = await run('list_agent_models', { engine: 'api' });
    const ids = groups.map((g: { provider: string }) => g.provider);
    assert.ok(ids.includes('openrouter') && ids.includes('opencode-go'), ids.join());
    // a local server that is not running is left out; a service with no key is not listed
    assert.ok(!ids.includes('ollama') && !ids.includes('mistral'));
    const or = groups.find((g: { provider: string }) => g.provider === 'openrouter');
    assert.equal(or.billing, 'key');
    assert.deepEqual(
      or.models.map((m: { id: string }) => m.id),
      ['deepseek/deepseek-v4.1-flash', 'openai/gpt-5.5'],
    );
    const narrowed = await run('list_agent_models', { engine: 'api', q: 'glm' });
    assert.deepEqual(
      narrowed.groups.flatMap((g: { models: { id: string }[] }) => g.models.map((m) => m.id)),
      ['glm-5.3'],
    );
    // picked: a conversation keeps its engine, service and model, and a reply says which answered
    const c = await run('new_chat', { provider: 'openrouter', model: 'openai/gpt-5.5' });
    assert.deepEqual([c.engine, c.provider, c.model], ['api', 'openrouter', 'openai/gpt-5.5']);
  } finally {
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENCODE_GO_API_KEY;
  }
});

test('a custom service that lists no models keeps its key and says it needs a model, then is ready with one typed', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://maas.example/openai/v1/models');
    return new Response('{}', { status: 404 });
  });
  const r = await run('set_provider', { provider: 'custom', url: 'https://maas.example/openai/v1', key: 'sk-custom' });
  assert.deepEqual([r.ready, r.need, r.model], [false, 'model', null]);
  assert.equal((await run('list_providers', {})).providers.find((p: { id: string }) => p.id === 'custom').hasKey, true);
  const ok = await run('set_provider', { provider: 'custom', url: 'https://maas.example/openai/v1', model: 'deepseek-v4.1' });
  assert.deepEqual([ok.ready, ok.need, ok.model], [true, undefined, 'deepseek-v4.1']);
  const none = await run('set_provider', { provider: 'custom', url: '' });
  assert.deepEqual([none.ready, none.need], [false, 'url']);
});

test('model ids typed for a service that does not list them are kept, listed everywhere to switch between, and can be removed', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }));
  const url = 'https://maas.example/openai/v1';
  await run('set_provider', { provider: 'custom', url, key: 'sk-custom', model: 'deepseek-v4.1' });
  const r = await run('set_provider', { provider: 'custom', url, model: 'glm-5' });
  assert.deepEqual([r.ready, r.model, r.models], [true, 'glm-5', ['deepseek-v4.1', 'glm-5']]);
  const listed = (await run('list_providers', {})).providers.find((p: { id: string }) => p.id === 'custom');
  assert.deepEqual([listed.added, listed.models, listed.model], [['deepseek-v4.1', 'glm-5'], ['deepseek-v4.1', 'glm-5'], 'glm-5']);
  assert.deepEqual((await run('list_models', { provider: 'custom' })).models, [{ id: 'deepseek-v4.1' }, { id: 'glm-5' }]);
  const group = (await run('list_agent_models', { engine: 'api' })).groups.find((g: { provider: string }) => g.provider === 'custom');
  assert.deepEqual(
    group.models.map((m: { id: string }) => m.id),
    ['deepseek-v4.1', 'glm-5'],
  );
  // add_model keeps one without switching to it; use: true switches
  assert.deepEqual((await run('add_model', { provider: 'custom', model: 'qwen-4' })).model, 'glm-5');
  assert.deepEqual((await run('add_model', { provider: 'custom', model: 'qwen-4', use: true })).added, ['deepseek-v4.1', 'glm-5', 'qwen-4']);
  // removing the model in use goes back to the first one kept
  const gone = await run('remove_model', { provider: 'custom', model: 'qwen-4' });
  assert.deepEqual([gone.added, gone.model], [['deepseek-v4.1', 'glm-5'], 'deepseek-v4.1']);
});

test('a model the service lists is not kept as added by hand', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ id: 'deepseek-chat' }] }));
  await run('set_provider', { provider: 'deepseek', key: 'good', model: 'deepseek-chat' });
  assert.equal((await run('list_providers', {})).providers.find((p: { id: string }) => p.id === 'deepseek').added, undefined);
});

test('a custom service whose list sits beside its chat path is read there, without the models the key was not given', async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    if (url === 'https://maas2.example/v1/models')
      return Response.json({
        object: 'list',
        data: [
          { id: 'deepseek-v4.1-flash-1017', object: 'model', status: 'active', owned_by: 'system' },
          { id: 'glm-5.3', object: 'model', status: 'disabled', owned_by: 'system' },
        ],
      });
    return new Response('{}', { status: 404 });
  });
  const r = await run('list_models', { provider: 'custom', url: 'https://maas2.example/openai/v1', key: 'sk-maas' });
  assert.deepEqual(asked, ['https://maas2.example/openai/v1/models', 'https://maas2.example/v1/models']);
  assert.equal(r.live, true);
  assert.ok(r.models.some((m: { id: string }) => m.id === 'deepseek-v4.1-flash-1017'));
  assert.ok(!r.models.some((m: { id: string }) => m.id === 'glm-5.3'));
});

test('Huawei Cloud MaaS chats at /openai/v1 and lists the models opened for the key from /v1/models', async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    if (url === 'https://api.modelarts-maas.com/v1/models')
      return Response.json({
        object: 'list',
        data: [
          { id: 'deepseek-v4.1-flash-1017', object: 'model', status: 'active' },
          { id: 'glm-5.3', object: 'model', status: 'disabled' },
        ],
      });
    return new Response('{}', { status: 404 });
  });
  const r = await run('set_provider', { provider: 'modelarts', key: 'maas-key' });
  assert.deepEqual([r.ready, r.model, r.models], [true, 'deepseek-v4.1-flash-1017', ['deepseek-v4.1-flash-1017']]);
  assert.deepEqual(asked, ['https://api.modelarts-maas.com/openai/v1/models', 'https://api.modelarts-maas.com/v1/models']);
});

test("on the web, a listed service's address pasted as a custom one goes through that service's relay", async (t) => {
  const { route } = await import('../agent/providers.ts');
  const before = route.via;
  route.via = (p) => (p.browser ? null : `https://app.example/relay/${p.id}${p.relayPath ?? ''}`);
  t.after(() => (route.via = before));
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    return url.endsWith('/relay/modelarts/v1/models')
      ? Response.json({ data: [{ id: 'deepseek-v4.1-flash-1017', status: 'active' }] })
      : new Response('{}', { status: 404 });
  });
  const r = await run('list_models', { provider: 'custom', url: 'https://api.modelarts-maas.com/openai/v1', key: 'maas-key' });
  assert.equal(asked[0], 'https://app.example/relay/modelarts/openai/v1/models');
  assert.ok(r.models.some((m: { id: string }) => m.id === 'deepseek-v4.1-flash-1017'));
  assert.equal(asked[1], 'https://app.example/relay/modelarts/v1/models');
  // another site is called as it is
  await run('list_models', { provider: 'custom', url: 'https://llm.example/v1', key: 'k' });
  assert.equal(asked.at(-1), 'https://llm.example/v1/models');
});

test('a custom server at a plain-http address on the local network is ready with no key, and is sent none', async (t) => {
  const s = readProviders();
  // what the tests before saved for the custom service
  delete s.keys.custom;
  delete s.models.custom;
  delete s.added?.custom;
  writeProviders(s);
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'http://192.168.1.20:11434/v1/models');
    assert.equal(new Headers(init.headers).get('authorization'), null);
    return Response.json({ data: [{ id: 'qwen3:8b' }] });
  });
  const r = await run('set_provider', { provider: 'custom', url: 'http://192.168.1.20:11434/v1' });
  assert.deepEqual([r.ready, r.model], [true, 'qwen3:8b']);
  // the key field still shows: a key typed for such a server is kept and sent
  assert.equal((await run('list_providers', {})).providers.find((p: { id: string }) => p.id === 'custom').hasKey, false);
  // an https one still needs a key
  const far = await run('set_provider', { provider: 'custom', url: 'https://llm.example/v1' });
  assert.deepEqual([far.ready, far.need], [false, 'key']);
});

test('several custom addresses are kept apart, each with its own key and model, named by its host, and one is forgotten', async (t) => {
  const s = readProviders();
  delete s.keys.custom;
  delete s.models.custom;
  delete s.added?.custom;
  writeProviders(s);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === 'http://192.168.1.20:11434/v1/models') return Response.json({ data: [{ id: 'qwen3:8b' }] });
    if (url === 'http://192.168.1.30:1234/v1/models') return Response.json({ data: [{ id: 'gemma-3' }] });
    return new Response('{}', { status: 404 });
  });
  await run('set_provider', { provider: 'custom', url: 'http://192.168.1.20:11434/v1' });
  // the first has an address, so the next is offered, empty, to add another
  let listed = (await run('list_providers', {})).providers.filter((p: { id: string }) => p.id.startsWith('custom'));
  assert.deepEqual(
    listed.map((p: { id: string; label: string; url: string }) => [p.id, p.label, p.url]),
    [
      ['custom', '自定义 · 192.168.1.20:11434', 'http://192.168.1.20:11434/v1'],
      ['custom-2', '自定义（OpenAI 兼容）', ''],
    ],
  );
  const second = await run('set_provider', { provider: 'custom-2', url: 'http://192.168.1.30:1234/v1' });
  assert.deepEqual([second.ready, second.model], [true, 'gemma-3']);
  listed = (await run('list_providers', {})).providers.filter((p: { id: string }) => p.id.startsWith('custom'));
  assert.deepEqual(
    listed.map((p: { id: string; model: string | null }) => [p.id, p.model]),
    [
      ['custom', 'qwen3:8b'],
      ['custom-2', 'gemma-3'],
      ['custom-3', null],
    ],
  );
  // both answer in the composer's model menu, each as its own service
  const groups = (await run('list_agent_models', { engine: 'api' })).groups.map((g: { provider: string; label: string }) => [g.provider, g.label]);
  assert.ok(groups.some(([p]: string[]) => p === 'custom') && groups.some(([p]: string[]) => p === 'custom-2'));
  // forgetting the active one leaves the other custom one active
  const gone = await run('remove_provider', { provider: 'custom-2' });
  assert.deepEqual(gone, { provider: 'custom-2', active: 'custom' });
  listed = (await run('list_providers', {})).providers.filter((p: { id: string }) => p.id.startsWith('custom'));
  assert.deepEqual(
    listed.map((p: { id: string }) => p.id),
    ['custom', 'custom-2'],
  );
  await assert.rejects(run('remove_provider', { provider: 'deepseek' }), /只能删除自定义服务/);
});
