// Compile-only tests run by pnpm typecheck: the models and plugins batch's inputs and results (core/model-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// what a service still needs stays what agent/providers.ts says
const sameNeed: Same<import('../core/model-rpc.ts').Need, import('../agent/providers.ts').Need> = true;
void sameNeed;

async function models(base: string) {
  // @ts-expect-error a service is one agent/providers.ts knows
  void requestOperation(base, 'set_provider', { provider: 'nobody' });
  // @ts-expect-error list_models names its service
  void requestOperation(base, 'list_models', { q: 'gpt' });
  // @ts-expect-error remove_model names the model
  void requestOperation(base, 'remove_model', { provider: 'custom' });
  // @ts-expect-error list_plugins takes nothing
  void requestOperation(base, 'list_plugins', { dir: 'plugins' });
  const set = await (await requestOperation(base, 'set_provider', { provider: 'deepseek', key: 'sk-x' })).json();
  if (set.ok) void (set.result.need satisfies 'service' | 'key' | 'url' | 'model' | undefined);
  const listed = await (await requestOperation(base, 'list_providers', {})).json();
  if (listed.ok) listed.result.providers.map((p) => p.free?.limits);
  const read = await (await requestOperation(base, 'list_models', { provider: 'openrouter', q: 'claude' })).json();
  if (read.ok) read.result.models.map((m) => m.name ?? m.id);
  const plugins = await (await requestOperation(base, 'list_plugins', {})).json();
  if (plugins.ok) plugins.result.map((p) => p.place satisfies 'side' | 'sub');
}
void models;
