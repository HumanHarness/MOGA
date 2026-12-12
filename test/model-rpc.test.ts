// list_providers, set_provider, list_models, remove_model and list_plugins over HTTP and the Studio's Hono client, the
// calls Settings › Providers, the composer's setup card and the plugin panels make: model services are the computer's
// (kept in the MOGA home, a fresh one here) whichever project the URL names, a project's plugins are that project's, and each refusal
// keeps its words. No service is asked over the network: the services used here have no key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { PROVIDERS } from '../agent/providers.ts';
import { MORE_CUSTOM_IDS, PROVIDER_IDS } from '../core/model-rpc.ts';
import { MORE_CUSTOM_IDS as AGENT_CUSTOM_IDS } from '../agent/providers.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

test('the Studio names every model service agent/providers.ts knows, in its order', () => {
  assert.deepEqual(
    PROVIDER_IDS,
    PROVIDERS.map((p) => p.id),
  );
  assert.deepEqual(MORE_CUSTOM_IDS, AGENT_CUSTOM_IDS);
});

test('model services are set up and a project lists its plugins through HTTP and Hono', async (t) => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });

  // a custom service with a model typed by hand: saved and active, the model kept as added, and (https, not a server on
  // the local network) it still needs a key
  const set = await (await requestOperation(scoped, 'set_provider', { provider: 'custom', url: 'https://127.0.0.1:9/v1', model: 'my-model' })).json();
  assert.ok(set.ok);
  assert.deepEqual(set.result, { provider: 'custom', model: 'my-model', models: ['my-model'], ready: false, need: 'key' });
  const unknown = await (await plain(scoped, 'set_provider', { provider: 'nobody' })).json();
  assert.match(unknown.error, /^invalid input for set_provider: provider must be one of "deepseek", "opencode-go", /);

  // the computer's services, the same whichever project the URL names
  const listed = await (await requestOperation(base, 'list_providers', {})).json();
  assert.ok(listed.ok);
  assert.equal(listed.result.active, 'custom');
  const custom = listed.result.providers.find((p) => p.id === 'custom');
  assert.deepEqual([custom?.hasKey, custom?.model, custom?.added, custom?.url], [false, 'my-model', ['my-model'], 'https://127.0.0.1:9/v1']);
  const there = await (await requestOperation(scoped, 'list_providers', {})).json();
  assert.deepEqual(there.ok ? there.result : null, listed.result);
  // every service, then (the custom one having an address) the next custom one, empty, to add another
  assert.deepEqual(
    listed.result.providers.map((p) => p.id),
    [...PROVIDER_IDS, 'custom-2'],
  );

  // with no key a service answers the models it suggests, read from nowhere
  const models = await (await requestOperation(scoped, 'list_models', { provider: 'mistral' })).json();
  assert.ok(models.ok);
  assert.deepEqual([models.result.provider, models.result.live, models.result.model], ['mistral', false, 'mistral-large-latest']);
  assert.ok(models.result.models.some((m) => m.id === 'mistral-large-latest'));
  const noProvider = await (await plain(scoped, 'list_models', {})).json();
  assert.deepEqual([noProvider.ok, noProvider.error], [false, "invalid input for list_models: input must have required property 'provider'"]);

  // the model added by hand is forgotten
  const removed = await (await requestOperation(scoped, 'remove_model', { provider: 'custom', model: 'my-model' })).json();
  assert.deepEqual(removed.ok ? removed.result : null, { provider: 'custom', added: [], model: null });
  const noModel = await (await plain(scoped, 'remove_model', { provider: 'custom' })).json();
  assert.deepEqual([noModel.ok, noModel.error], [false, "invalid input for remove_model: input must have required property 'model'"]);

  // a project's plugins are its own
  const dir = path.join(other.project.dir, 'plugins', 'notes');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ title: 'Notes', place: 'sub' }));
  const plugins = await (await requestOperation(scoped, 'list_plugins', {})).json();
  assert.deepEqual(plugins.ok ? plugins.result : null, [
    { id: 'notes', title: 'Notes', icon: 'puzzle', place: 'sub', order: 50, url: '/plugins/notes/index.html' },
  ]);
  const none = await (await requestOperation(base, 'list_plugins', {})).json();
  assert.deepEqual(none.ok ? none.result : null, []);
  fs.writeFileSync(path.join(dir, 'plugin.json'), '{ not json');
  const broken = await (await requestOperation(scoped, 'list_plugins', {})).json();
  assert.deepEqual(broken.ok ? null : broken.error, "Expected property name or '}' in JSON at position 2 (line 1 column 3)");
});
