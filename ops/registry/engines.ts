// What answers in a conversation (FR8): the engines, the model services with their keys, and their models. Part of the
// operation registry (DP6): ops/registry.ts lists these in OPERATIONS at their place, so the order every surface shows
// stays the same.
import os from 'node:os';
import { ENGINES } from '../../agent/engines.ts';
import {
  PROVIDERS,
  active,
  addModel,
  addedModels,
  customUrl,
  forgetCustom,
  hasKey,
  isCustom,
  MORE_CUSTOM_IDS,
  keyless,
  keyOf,
  listModelInfo,
  providerOf,
  readProviders,
  serviceModels,
  services,
  setCustomUrl,
  writeProviders,
  type ProviderId,
} from '../../agent/providers.ts';
import { rpcOperation, type Operation } from '../operation.ts';

/** Settings with a custom service's address replaced, not saved (a list read before the address is). */
function withUrl(s: ReturnType<typeof readProviders>, id: string, url: string) {
  const t = { ...s, ...(s.urls ? { urls: { ...s.urls } } : {}) };
  setCustomUrl(t, id, url);
  return t;
}
import { limitOf } from '../../agent/limits.ts';

export const ENGINE_OPERATIONS: Operation[] = [
  rpcOperation('list_engines', {
    fr: 'FR8',
    description:
      'Agents a conversation can run on, and whether each is ready here: api (the model service set up with set_provider), claude (Claude Code on your Claude subscription), codex (Codex on your ChatGPT subscription), deepseek (the newest DeepSeek on OpenCode Go).',
    run: () => Object.values(ENGINES).map((e) => ({ id: e.id, label: e.label, ...e.available() })),
  }),
  rpcOperation('list_agent_models', {
    fr: 'FR8',
    description:
      "Every model a conversation can answer with, grouped by who serves it, as the composer's model menu lists them: Claude Code's and Codex's models as their logins list them, each group saying whether a subscription (its plan) or an API key pays for it; then each model service you have a key for (saved, or in its environment variable) with every model it offers, always on a key. A group that cannot answer here says why. Pick one with chat_send or new_chat: engine, model and (for a service) provider.",
    positional: ['q'],
    run: async (_ctx, i) => {
      const words = String(i.q ?? '')
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const only = (ms: { id: string; name?: string }[]) =>
        words.length ? ms.filter((m) => words.every((w) => `${m.id} ${m.name ?? ''}`.toLowerCase().includes(w))) : ms;
      const agents = (['claude', 'codex'] as const)
        .filter((id) => !i.engine || i.engine === id)
        .map(async (id) => {
          const e = ENGINES[id];
          const ok = e.available();
          const base = { engine: id, label: e.label };
          if (!ok.ok) return { ...base, ok: false, detail: ok.detail, models: [] };
          try {
            const c = await e.catalog!();
            return {
              ...base,
              ok: true,
              detail: ok.detail,
              ...(c.billing ? { billing: c.billing } : {}),
              ...(c.plan ? { plan: c.plan } : {}),
              models: only(c.models),
            };
          } catch (err) {
            return { ...base, ok: false, detail: (err as Error).message, models: [] };
          }
        });
      const s = readProviders();
      // in a browser tab a server on this computer is asked only once the person picked it: asking every one on each
      // load fails in the console, and the browser may ask the person to let the page reach the local network
      const tab = (os.platform() as string) === 'browser';
      const asks = (p: (typeof PROVIDERS)[number]) => hasKey(p, s) && (!isCustom(p.id) || !!customUrl(p.id, s)) && !(tab && p.local && s.active !== p.id);
      const answering = services(s)
        .filter((p) => (!i.engine || i.engine === 'api') && asks(p))
        .map(async (p) => {
          const r = await listModelInfo(p, keyOf(p, s) ?? p.id, s).catch((err: Error) => ({ models: [], live: false, error: err.message }));
          // a server on this computer that is not running has no models to offer
          if (p.local && !r.live) return null;
          const model = s.models[p.id] ?? p.models[0] ?? null;
          const models = r.models.length ? r.models : model ? [{ id: model }] : [];
          return {
            engine: 'api' as const,
            provider: p.id,
            label: p.label,
            ok: !('error' in r),
            detail: 'error' in r ? r.error : p.label,
            billing: 'key' as const,
            // the service the api engine answers with when a conversation names none
            ...(s.active === p.id ? { active: true } : {}),
            live: r.live,
            model,
            // a model the service refused for now says so, and until when (limits.ts)
            models: only(models).map((m) => {
              const limit = limitOf(p.id, m.id);
              return limit ? { ...m, limit: { kind: limit.kind, ...(limit.until ? { until: limit.until } : {}) } } : m;
            }),
          };
        });
      return { groups: (await Promise.all([...agents, ...answering])).filter((g) => g !== null) };
    },
  }),
  rpcOperation('list_providers', {
    fr: 'FR8',
    description:
      'Model services the api engine can run on with your own key (DeepSeek, OpenCode Go, OpenRouter, Claude, OpenAI, Gemini, xAI, Groq, Mistral, Kimi, GLM, Qwen, SiliconFlow, Volcengine Ark, Huawei Cloud ModelArts MaaS, Together, Fireworks, Ollama and LM Studio on this computer, any OpenAI-compatible URL, several of those: custom, custom-2 … each named by its host, with one more free to add while there is room): each with whether a key is set (saved, or in its environment variable; never the key), its model, its suggested models and where to get a key, and for the ones with a free model (Gemini, GLM, OpenRouter) that model and its limits; and the active one; models added by hand (add_model) come first, under added too. list_models gives every model a service offers.',
    run: () => {
      const s = readProviders();
      return {
        active: s.active ?? null,
        providers: services(s).map((p) => ({
          id: p.id,
          label: p.label,
          keyUrl: p.keyUrl ?? null,
          // a key is set (or none is ever asked for), not merely none needed: a custom server on the local network still shows its key field
          hasKey: !!(p.local || keyOf(p, s)),
          keyFrom: s.keys[p.id] ? 'saved' : keyOf(p, s) ? 'env' : null,
          ...(p.local ? { local: true } : {}),
          ...(p.env ? { env: p.env } : {}),
          model: s.models[p.id] ?? p.models[0] ?? null,
          models: [...addedModels(p, s), ...p.models.filter((m) => !addedModels(p, s).includes(m))],
          ...(addedModels(p, s).length ? { added: addedModels(p, s) } : {}),
          ...(p.free ? { free: p.free } : {}),
          ...(isCustom(p.id) ? { url: customUrl(p.id, s) } : {}),
        })),
      };
    },
  }),
  rpcOperation('set_provider', {
    writes: true,
    idempotent: true,
    fr: 'FR8',
    description:
      'Make a model service the one the api engine runs on, with your key, a model and (for custom) its OpenAI-compatible URL; kept in the MOGA home, not the project. With a key it first asks the service for its models, so a key it refuses is an error and nothing is saved. Answers the models the key can use, whether the api engine is ready, and when it is not what it still needs (need: key, url or model; a custom service that lists no models needs its model id given). A model the service does not list is kept as added by hand (add_model), so it stays to switch back to.',
    run: async (_ctx, i) => {
      const s = readProviders();
      const p = providerOf(i.provider)!;
      if (i.url !== undefined && isCustom(p.id)) setCustomUrl(s, p.id, i.url);
      const key = i.key?.trim() || keyOf(p, s);
      const listed = key || keyless(p, s) ? (await serviceModels(p, key, s)).models.map((m) => m.id) : p.models;
      if (i.key?.trim()) s.keys[p.id] = i.key.trim();
      // a model the service does not list is one typed by hand: kept, to switch back to
      if (i.model?.trim()) addModel(s, p, i.model.trim(), listed);
      const models = [...addedModels(p, s).filter((m) => !listed.includes(m)), ...listed];
      if (i.model?.trim()) s.models[p.id] = i.model.trim();
      else if (!s.models[p.id] || !models.includes(s.models[p.id]!)) s.models[p.id] = p.models.find((m) => models.includes(m)) ?? models[0];
      s.active = p.id;
      writeProviders(s);
      const a = active(s);
      return { provider: p.id, model: s.models[p.id] ?? null, models, ready: !('missing' in a), ...('missing' in a ? { need: a.need } : {}) };
    },
  }),
  rpcOperation('list_models', {
    fr: 'FR8',
    description:
      "Every model a model service offers, read from the service itself (OpenRouter's whole catalogue, OpenCode Go's, your OpenAI or Anthropic account's …), with its display name where the service gives one; models that do not chat (embeddings, speech, images) are left out. Uses the key given, else the saved one or its environment variable; a key the service refuses is an error. Without a key (or when the service has no list) it answers the suggested models with live: false.",
    positional: ['provider', 'q'],
    run: async (_ctx, i) => {
      const s = readProviders();
      const p = providerOf(i.provider)!;
      const r = await listModelInfo(p, i.key?.trim() || keyOf(p, s), i.url !== undefined && isCustom(p.id) ? withUrl(s, p.id, i.url) : s);
      const words = (i.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const models = words.length ? r.models.filter((m) => words.every((w: string) => `${m.id} ${m.name ?? ''}`.toLowerCase().includes(w))) : r.models;
      return { provider: p.id, live: r.live, model: s.models[p.id] ?? p.models[0] ?? null, models };
    },
  }),
  {
    name: 'add_model',
    writes: true,
    idempotent: true,
    fr: 'FR8',
    description:
      "Keep a model id for a model service by hand: one it takes but does not list (a custom OpenAI-compatible service with no model list, or a model its list leaves out). It is listed first with the service's own models wherever a model is picked (list_models, list_agent_models, the composer's model menu), to switch to. use: true also makes it the service's model. Kept in the MOGA home.",
    input: {
      type: 'object',
      required: ['provider', 'model'],
      properties: {
        provider: { enum: [...PROVIDERS.map((p) => p.id), ...MORE_CUSTOM_IDS] },
        model: { type: 'string', description: 'The model id, as the service names it in a request' },
        use: { type: 'boolean', description: "Also make it the service's model" },
      },
    },
    positional: ['provider', 'model'],
    run: (_ctx, i) => {
      const s = readProviders();
      const p = providerOf(i.provider)!;
      const model = String(i.model).trim();
      if (!model) throw new Error('model 不能是空的');
      addModel(s, p, model, []);
      if (i.use) s.models[p.id] = model;
      writeProviders(s);
      return { provider: p.id, added: addedModels(p, s), model: s.models[p.id] ?? p.models[0] ?? null };
    },
  },
  rpcOperation('remove_model', {
    writes: true,
    idempotent: true,
    fr: 'FR8',
    description: "Forget a model id added by hand for a model service (add_model). When it was the service's model, the service goes back to its first model.",
    positional: ['provider', 'model'],
    run: (_ctx, i) => {
      const s = readProviders();
      const p = providerOf(i.provider)!;
      const left = addedModels(p, s).filter((m) => m !== i.model);
      s.added = { ...s.added, [p.id]: left };
      if (!left.length) delete s.added[p.id];
      if (s.models[p.id] === i.model) {
        const next = left[0] ?? p.models[0];
        if (next) s.models[p.id] = next;
        else delete s.models[p.id];
      }
      writeProviders(s);
      return { provider: p.id, added: left, model: s.models[p.id] ?? null };
    },
  }),
  rpcOperation('remove_provider', {
    writes: true,
    idempotent: true,
    destructive: true,
    fr: 'FR8',
    description:
      'Forget a custom model service (custom, custom-2 …): its address, its key and its models. When it was the active one, another custom service with an address becomes active, else none. The listed services (DeepSeek, OpenAI …) are not removed: set another key over theirs.',
    positional: ['provider'],
    run: (_ctx, i) => {
      if (!isCustom(i.provider)) throw new Error(`只能删除自定义服务，${i.provider} 不是`);
      const s = readProviders();
      forgetCustom(s, i.provider as ProviderId);
      writeProviders(s);
      return { provider: i.provider, active: s.active ?? null };
    },
  }),
];
