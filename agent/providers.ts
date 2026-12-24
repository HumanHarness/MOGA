// Model providers a person brings their own key for (DP8): the `api` engine runs a conversation on whichever one they
// set up, in the desktop Studio and on the web alike. Every provider here speaks the OpenAI chat completions protocol
// with tool calls (Anthropic and Gemini through their compatibility endpoints), so one loop (api-chat.ts) serves all.
// The choice is kept in the MOGA home (providers.json), never in a project; the keys in the system's store for secrets
// where this computer has one (secrets.ts), else in that file.
import fs from 'node:fs';
import path from 'node:path';
import { home } from '../ops/projects.ts';
import { writeFileAtomic } from '../ops/write-atomic.ts';
import { accountOf, forget, isMarker, keep, reveal, secretStore } from './secrets.ts';

/** The custom services after the first (`custom`): a person may keep several OpenAI-compatible addresses (a model on
 * each of two computers of their network, and one in the cloud), each with its own key and model. */
export const MORE_CUSTOM_IDS = ['custom-2', 'custom-3', 'custom-4', 'custom-5', 'custom-6', 'custom-7', 'custom-8', 'custom-9'] as const;
/** A custom service: `custom` or one after it. */
export const isCustom = (id: string | undefined | null) => id === 'custom' || (MORE_CUSTOM_IDS as readonly string[]).includes(id ?? '');
export type ProviderId =
  | 'deepseek'
  | 'opencode-go'
  | 'openrouter'
  | 'anthropic'
  | 'openai'
  | 'gemini'
  | 'xai'
  | 'groq'
  | 'mistral'
  | 'moonshot'
  | 'zhipu'
  | 'qwen'
  | 'siliconflow'
  | 'volcengine'
  | 'modelarts'
  | 'together'
  | 'fireworks'
  | 'ollama'
  | 'lmstudio'
  | 'custom'
  | (typeof MORE_CUSTOM_IDS)[number];
export type Provider = {
  id: ProviderId;
  label: string;
  /** The OpenAI-compatible base URL (…/v1). */
  url: string;
  /** Where a person makes a key. */
  keyUrl?: string;
  /** Models offered before the provider's own list is read (no key yet, or it has no list); the first is the default. */
  models: string[];
  /** A web page may call it directly (CORS); otherwise the web version goes through its relay (web/worker.ts). */
  browser: boolean;
  /** Extra headers it wants. */
  headers?: Record<string, string>;
  /** The environment variable a key is read from when none is saved. */
  env?: string;
  /** It runs on the person's own computer and takes no key. */
  local?: boolean;
  /** Its model list answers without a key. */
  openList?: boolean;
  /** The path of `url` past the host, when the web version's relay forwards to the host (web/worker.ts RELAYS): the
   * relayed address is `/relay/<id><relayPath>`. */
  relayPath?: string;
  /** Where else its model list is, when not under `url`: `url` ending in `from`, with `to` in its place (ModelArts MaaS
   * chats at …/openai/v1 and lists at …/v1). */
  listAlso?: { from: string; to: string };
  /** A model it serves free on a key anyone can make (no card), to try MOGA with: what it is limited by is said in the
   * Studio's setup (providers.free_<id>). Checked against each service's own pages on 2026-12-03. */
  free?: { model: string; limits: string };
};

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
/** OpenCode Go, or what stands in for it (MOGA_AGENT_URL: a test's model): where its engine (engines.ts) sends a turn
 * is where its models are read. */
export const OPENCODE_GO = env?.MOGA_AGENT_URL || 'https://opencode.ai/inference/go/v1';

export const PROVIDERS: Provider[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    url: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    browser: true,
    env: 'DEEPSEEK_API_KEY',
  },
  {
    id: 'opencode-go',
    label: 'OpenCode Go',
    url: OPENCODE_GO,
    keyUrl: 'https://opencode.ai/auth',
    models: ['deepseek-v4.1-flash', 'deepseek-v4-pro', 'kimi-k3.1-pro', 'glm-5.3'],
    browser: false,
    env: 'OPENCODE_GO_API_KEY',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/settings/keys',
    models: ['deepseek/deepseek-v4.1-flash', 'anthropic/claude-sonnet-5.5', 'openai/gpt-5.5', 'google/gemini-3-pro'],
    browser: true,
    headers: { 'x-title': 'MOGA' },
    env: 'OPENROUTER_API_KEY',
    openList: true,
    free: {
      model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
      limits: ':free models: 20 requests a minute and 50 a day (1,000 a day after buying $10 of credits); free providers may log prompts',
    },
  },
  {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    url: 'https://api.anthropic.com/v1',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
    browser: false,
    env: 'ANTHROPIC_API_KEY',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    url: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    models: ['gpt-5.5', 'gpt-5.5-mini'],
    browser: true,
    env: 'OPENAI_API_KEY',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    models: ['gemini-3-pro', 'gemini-3-flash'],
    browser: false,
    env: 'GEMINI_API_KEY',
    free: {
      model: 'gemini-3.8-flash',
      limits: "Google AI Studio's free tier: daily limits per project; free-tier prompts may be used to improve Google's products",
    },
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    url: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai',
    models: ['grok-4'],
    browser: false,
    env: 'XAI_API_KEY',
  },
  {
    id: 'groq',
    label: 'Groq',
    url: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    models: ['moonshotai/kimi-k2-instruct', 'openai/gpt-oss-120b'],
    browser: false,
    env: 'GROQ_API_KEY',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    url: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    models: ['mistral-large-latest', 'mistral-medium-latest'],
    browser: false,
    env: 'MISTRAL_API_KEY',
  },
  {
    id: 'moonshot',
    label: 'Kimi (Moonshot)',
    url: 'https://api.moonshot.cn/v1',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    models: ['kimi-k3', 'kimi-latest'],
    browser: false,
    env: 'MOONSHOT_API_KEY',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    models: ['glm-5.3', 'glm-5.3-flash'],
    browser: false,
    env: 'ZHIPU_API_KEY',
    free: { model: 'glm-4.7-flash', limits: 'Free on BigModel, one request at a time' },
  },
  {
    id: 'qwen',
    label: '通义千问（阿里云百炼）',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://bailian.console.aliyun.com/?apiKey=1',
    models: ['qwen4-max', 'qwen3.8-flash'],
    browser: false,
    env: 'DASHSCOPE_API_KEY',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    url: 'https://api.siliconflow.cn/v1',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    models: ['deepseek-ai/DeepSeek-V4.1-Flash'],
    browser: false,
    env: 'SILICONFLOW_API_KEY',
  },
  {
    id: 'volcengine',
    label: '火山方舟（豆包）',
    url: 'https://ark.cn-beijing.volces.com/api/v3',
    keyUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    models: [],
    browser: false,
    env: 'ARK_API_KEY',
  },
  {
    // ModelArts Studio (MaaS): an OpenAI-compatible endpoint at /openai/v1 whose model list is at /v1/models, every
    // model with `status` (disabled: not opened for the key). https://support.huaweicloud.com/model-call-maas/model-call-029.html
    id: 'modelarts',
    label: '华为云 MaaS',
    url: 'https://api.modelarts-maas.com/openai/v1',
    keyUrl: 'https://www.huaweicloud.com/product/modelarts/studio.html',
    models: [],
    browser: false,
    env: 'MODELARTS_MAAS_API_KEY',
    relayPath: '/openai/v1',
    listAlso: { from: '/openai/v1', to: '/v1' },
  },
  {
    id: 'together',
    label: 'Together AI',
    url: 'https://api.together.xyz/v1',
    keyUrl: 'https://api.together.ai/settings/api-keys',
    models: ['deepseek-ai/DeepSeek-V4.1-Flash'],
    browser: false,
    env: 'TOGETHER_API_KEY',
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    url: 'https://api.fireworks.ai/inference/v1',
    keyUrl: 'https://app.fireworks.ai/settings/users/api-keys',
    models: [],
    browser: false,
    env: 'FIREWORKS_API_KEY',
  },
  { id: 'ollama', label: 'Ollama（本机）', url: 'http://localhost:11434/v1', models: [], browser: true, local: true, openList: true },
  { id: 'lmstudio', label: 'LM Studio（本机）', url: 'http://localhost:1234/v1', models: [], browser: true, local: true, openList: true },
  { id: 'custom', label: '自定义（OpenAI 兼容）', url: '', models: [], browser: true },
];
const CUSTOM = PROVIDERS.find((p) => p.id === 'custom')!;
/** A service by id: one of PROVIDERS, or a custom one after the first (`custom-2` …), which is `custom` under its id. */
export const providerOf = (id: string): Provider | undefined =>
  PROVIDERS.find((p) => p.id === id) ?? (isCustom(id) ? { ...CUSTOM, id: id as ProviderId } : undefined);

export type ProviderSettings = {
  /** The provider the `api` engine runs on. */
  active?: ProviderId;
  keys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;
  /** The first custom provider's base URL. */
  url?: string;
  /** The base URLs of the custom providers after the first, by id (`custom-2` …). */
  urls?: Partial<Record<ProviderId, string>>;
  /** Model ids added by hand, per service: ones it takes but does not list (a custom service with no model list, or a
   * model a service's list leaves out). Listed with its own models everywhere a model is picked. */
  added?: Partial<Record<ProviderId, string[]>>;
};

/** A custom service's base URL ('' for any other, or one with none yet). */
export const customUrl = (id: string, s: ProviderSettings): string =>
  id === 'custom' ? (s.url ?? '') : isCustom(id) ? (s.urls?.[id as ProviderId] ?? '') : '';
/** Sets (or, with '', clears) a custom service's base URL. */
export function setCustomUrl(s: ProviderSettings, id: string, url: string) {
  if (id === 'custom') s.url = url;
  else if (isCustom(id)) {
    s.urls = { ...s.urls, [id]: url };
    if (!url) delete s.urls[id as ProviderId];
    if (!Object.keys(s.urls).length) delete s.urls;
  }
}
/** Every service a person can set up, in order: PROVIDERS, the custom ones after the first that have an address, then
 * (once every custom one has an address) the next free one, to add another. A custom one with an address is named by
 * its host, so several stand apart. */
export function services(s: ProviderSettings): Provider[] {
  const more = MORE_CUSTOM_IDS.filter((id) => customUrl(id, s));
  const next = customUrl('custom', s) ? MORE_CUSTOM_IDS.find((id) => !customUrl(id, s)) : undefined;
  return [...PROVIDERS, ...[...more, ...(next ? [next] : [])].map((id) => providerOf(id)!)].map((p) => named(p, s));
}
/** A service as a person reads it: a custom one with an address named by its host. */
function named(p: Provider, s: ProviderSettings): Provider {
  const at = customUrl(p.id, s);
  return isCustom(p.id) && at ? { ...p, label: `自定义 · ${hostOf(at)}` } : p;
}
function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
/** Forgets a custom service: its address, key, model and models added by hand. The active service, when it was that
 * one, becomes another custom one with an address, else none. */
export function forgetCustom(s: ProviderSettings, id: ProviderId) {
  setCustomUrl(s, id, '');
  delete s.keys[id];
  delete s.models[id];
  if (s.added) delete s.added[id];
  if (s.active === id) s.active = (['custom', ...MORE_CUSTOM_IDS] as ProviderId[]).find((c) => customUrl(c, s));
  if (!s.active) delete s.active;
}

/** The model ids added by hand for a service (ProviderSettings.added). */
export const addedModels = (p: Provider, s: ProviderSettings): string[] => s.added?.[p.id] ?? [];
/** Keeps `model` among the ids added by hand for a service, unless the service lists it itself. Answers whether it was
 * added. */
export function addModel(s: ProviderSettings, p: Provider, model: string, listed: string[]): boolean {
  const mine = addedModels(p, s);
  if (!model || listed.includes(model) || mine.includes(model)) return false;
  s.added = { ...s.added, [p.id]: [...mine, model] };
  return true;
}

const file = () => path.join(home(), 'providers.json');
/** The file as it is, its keys as it keeps them (markers where the system's store has them: secrets.ts). */
function readFile(): ProviderSettings {
  try {
    return { keys: {}, models: {}, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {
    return { keys: {}, models: {} };
  }
}
/** The settings with every key as it is (read from the system's store where the file keeps a marker); a key the store
 * no longer has is left out, so the service asks for it again. A key still in plain text is moved into the store. */
export function readProviders(): ProviderSettings {
  const s = readFile();
  const keys: ProviderSettings['keys'] = {};
  let plain = false;
  for (const [id, kept] of Object.entries(s.keys) as [ProviderId, string][]) {
    if (!kept) continue;
    const key = reveal(accountOf(home(), id), kept);
    if (key) keys[id] = key;
    plain ||= !isMarker(kept);
  }
  const out = { ...s, keys };
  if (plain && secretStore()) writeProviders(out);
  return out;
}
/** Writes the settings, each key into the system's store where there is one (the file keeps a marker in its place);
 * a key gone since the last write is taken out of the store too. */
export function writeProviders(s: ProviderSettings) {
  const was = readFile().keys;
  const keys: ProviderSettings['keys'] = {};
  for (const [id, key] of Object.entries(s.keys) as [ProviderId, string][]) if (key) keys[id] = keep(accountOf(home(), id), key);
  for (const [id, kept] of Object.entries(was) as [ProviderId, string][]) if (isMarker(kept) && !keys[id]) forget(accountOf(home(), id));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  writeFileAtomic(file(), JSON.stringify({ ...s, keys }, null, 2) + '\n', { mode: 0o600 });
}

/** Where requests for a provider go: its own URL, or on the web the relay for the ones a page cannot call. `by`: who
 * sends a request to `url` when the page cannot (null: the page's own fetch). In the phone app a plain-http address (a
 * model on the local network) is sent by the app itself, as the engine page is https and its web view refuses one. */
export const route = {
  via: null as null | ((p: Provider) => string | null),
  by: null as null | ((url: string) => typeof fetch | null),
};
/** A request to a provider, sent by whoever `route.by` names for its address. */
export const send = (url: string, init?: RequestInit): Promise<Response> => (route.by?.(url) ?? fetch)(url, init);

/** In the web version, a request to another site that the browser refused outright: most often the service does not
 * let a web page call it (no CORS), as Huawei Cloud's ModelArts MaaS does not. Said as that, with the way out (the
 * desktop app calls it from the person's own computer), instead of the browser's bare "Failed to fetch". Null for any
 * other failure, and outside the web version. */
export function webBlocked(e: unknown, url: string): Error | null {
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin;
  if (!route.via || !(e instanceof TypeError) || !origin || url.startsWith(origin)) return null;
  let host = url;
  try {
    host = new URL(url).host;
  } catch {}
  return new Error(`网页版连不上 ${host}：这个服务不允许网页直接访问（CORS）。请用桌面版 MOGA，或换一家服务。`);
}
export function endpoint(p: Provider, s: ProviderSettings): string {
  const own = isCustom(p.id) ? customUrl(p.id, s) : p.url;
  return (route.via?.(p) ?? (isCustom(p.id) ? viaKnown(own) : null) ?? own).replace(/\/$/, '');
}

/** On the web, a custom address that is a listed service's (ModelArts MaaS's address pasted as a custom one) goes
 * through that service's relay, as the service picked by name does: the relay still forwards only to its own host. */
function viaKnown(own: string): string | null {
  if (!route.via || !own) return null;
  let u: URL;
  try {
    u = new URL(own);
  } catch {
    return null;
  }
  for (const q of PROVIDERS) {
    if (q.browser || !q.url) continue;
    const via = route.via(q);
    if (!via) continue;
    const at = new URL(q.url);
    if (at.host !== u.host) continue;
    // a relay to the host takes any path on it; one to a base URL only paths under it
    if (q.relayPath) return via.slice(0, via.length - q.relayPath.length) + u.pathname.replace(/\/$/, '');
    if (own.replace(/\/$/, '').startsWith(q.url)) return via + own.replace(/\/$/, '').slice(q.url.length);
  }
  return null;
}

/** The key a provider runs on: the one saved in Settings, else its environment variable; a local one needs none. */
export function keyOf(p: Provider, s: ProviderSettings): string | undefined {
  return s.keys[p.id] || (p.env ? env?.[p.env] : undefined) || undefined;
}
/** It needs no key: a server on this computer, or a custom one at a plain-http address, which is a server on the
 * person's own network (Ollama or LM Studio on another computer, reached from a phone); a key given is still sent. */
export const keyless = (p: Provider, s: ProviderSettings) => !!p.local || (isCustom(p.id) && /^http:\/\//i.test(customUrl(p.id, s)));
/** Whether a provider can be called as things stand: a key, or none needed. */
export const hasKey = (p: Provider, s: ProviderSettings) => !!(keyless(p, s) || keyOf(p, s));

export type Active = { provider: Provider; key: string; model: string; url: string; headers: Record<string, string> };
/** What a service still lacks before the `api` engine can call it, the first of them in the order the setup asks:
 * a service, its key, (custom) its address, a model. */
export type Need = 'service' | 'key' | 'url' | 'model';
/** The provider the `api` engine would use now, with its key and model, or what it still needs (`need`) and why. */
export function active(s = readProviders(), id?: string): Active | { missing: string; need: Need } {
  // a conversation may name another service with a key than the one Settings made active (the composer's API models)
  const found = (id ?? s.active) && providerOf((id ?? s.active)!);
  const p = found ? named(found, s) : undefined;
  if (!p) return { missing: '还没选模型服务：在设置里选一家，填上 key', need: 'service' };
  const key = keyOf(p, s) ?? (keyless(p, s) ? p.id : undefined);
  if (!key) return { missing: `${p.label} 还没有 key`, need: 'key' };
  const url = endpoint(p, s);
  if (!url) return { missing: '自定义服务还没有地址', need: 'url' };
  const model = s.models[p.id] ?? p.models[0];
  if (!model) return { missing: `${p.label} 还没选模型`, need: 'model' };
  return { provider: p, key, model, url, headers: { ...p.headers } };
}

/** A model a provider offers: its id (what a request names) and, where the provider gives one, its name. */
export type ModelInfo = { id: string; name?: string };

// what a model list holds besides models to chat with
const NOT_CHAT = /embed|whisper|tts|moderation|dall-e|rerank|transcri|realtime|sora|imagen|veo|^babbage|^davinci|-image|image-|audio/i;
const CHAT_TYPES = new Set(['chat', 'language', 'llm', 'text']);

/** A provider's own answer to "which models", in the shapes they give it (OpenAI's `data`, a bare list, Anthropic's
 * `display_name`, Gemini's `models/` ids), without the ones that do not chat. */
export function modelsOf(body: unknown): ModelInfo[] {
  const b = body as { data?: unknown; models?: unknown };
  const rows = (Array.isArray(body) ? body : Array.isArray(b?.data) ? b.data : Array.isArray(b?.models) ? b.models : []) as Record<string, unknown>[];
  const seen = new Set<string>();
  const out: ModelInfo[] = [];
  for (const r of rows) {
    const raw = typeof r?.id === 'string' ? r.id : typeof r?.name === 'string' && !r.id ? r.name : '';
    const id = raw.replace(/^models\//, '');
    if (!id || seen.has(id) || NOT_CHAT.test(id)) continue;
    if (typeof r.type === 'string' && !CHAT_TYPES.has(r.type)) continue;
    // a model the key has not been given (ModelArts MaaS lists every model, `status: "disabled"` on the ones not opened)
    if (r.status === 'disabled') continue;
    seen.add(id);
    const name = [r.display_name, r.name].find((n): n is string => typeof n === 'string' && n !== raw && n !== id);
    out.push(name ? { id, name } : { id });
  }
  return out;
}

const cache = new Map<string, { at: number; models: ModelInfo[] }>();
const FRESH = 10 * 60_000;

/** Every model a key can use, from the provider's own list (fetched again after ten minutes), and the ids added by hand
 * for it first; a key the provider refuses is an error. A provider with no list, or one that cannot be reached, answers
 * its suggested models (with the added ones). */
export async function listModelInfo(
  p: Provider,
  key: string | undefined,
  s: ProviderSettings,
  signal?: AbortSignal,
): Promise<{ models: ModelInfo[]; live: boolean }> {
  const r = await serviceModels(p, key, s, signal);
  const mine = addedModels(p, s).filter((id) => !r.models.some((m) => m.id === id));
  return mine.length ? { models: [...mine.map((id) => ({ id })), ...r.models], live: r.live } : r;
}

/** The service's own list (listModelInfo, without the ids added by hand). */
export async function serviceModels(
  p: Provider,
  key: string | undefined,
  s: ProviderSettings,
  signal?: AbortSignal,
): Promise<{ models: ModelInfo[]; live: boolean }> {
  const suggested = { models: p.models.map((id) => ({ id })), live: false };
  const base = endpoint(p, s);
  if (!base || (!key && !keyless(p, s) && !p.openList)) return suggested;
  const k = `${base}\n${key ?? ''}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < FRESH) return { models: hit.models, live: true };
  // Anthropic's list is its own API, with its own headers; the rest take the key as a bearer token
  const headers: Record<string, string> =
    p.id === 'anthropic'
      ? { 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' }
      : { ...(key && !p.local && key !== p.id ? { authorization: `Bearer ${key}` } : {}), ...p.headers };
  // a custom service's list may sit beside its chat path rather than under it: ModelArts MaaS chats at
  // …/openai/v1 and lists at /v1/models on the same host
  const also = p.listAlso && base.endsWith(p.listAlso.from) ? [base.slice(0, -p.listAlso.from.length) + p.listAlso.to] : [];
  // a custom one's beside it on its own host, through the relay when that host is a listed service's (viaKnown)
  const beside = isCustom(p.id) ? siblings(customUrl(p.id, s).replace(/\/$/, '')).map((x) => viaKnown(x) ?? x) : [];
  const lists = [base, ...also, ...beside];
  for (const at of lists) {
    const all = await readList(p, at, headers, signal);
    if (all === 'unreachable') return suggested;
    if (!all?.length) continue;
    cache.set(k, { at: Date.now(), models: all });
    return { models: all, live: true };
  }
  return suggested;
}

/** Where else on its host a custom service may list its models: `/v1` at the root, when the chat path is deeper. */
function siblings(base: string): string[] {
  try {
    const u = new URL(base);
    return u.pathname.replace(/\/$/, '') === '/v1' ? [] : [`${u.origin}/v1`];
  } catch {
    return [];
  }
}

/** One list, every page of it: null when there is none there, 'unreachable' when the host cannot be reached; a key the
 * service refuses is an error. */
async function readList(p: Provider, base: string, headers: Record<string, string>, signal?: AbortSignal): Promise<ModelInfo[] | null | 'unreachable'> {
  const all: ModelInfo[] = [];
  let after = '';
  for (let page = 0; page < 20; page++) {
    const q = p.id === 'anthropic' ? `?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ''}` : '';
    let res: Response;
    try {
      res = await send(`${base}/models${q}`, { headers, signal });
    } catch (e) {
      if (signal?.aborted) throw e;
      // a custom service the web version cannot reach: said, not taken for one with no list
      const blocked = isCustom(p.id) ? webBlocked(e, base) : null;
      if (blocked) throw blocked;
      return 'unreachable'; // a local server that is not running, or no network
    }
    if (res.status === 401 || res.status === 403) throw new Error(`${p.label} 不认这个 key（${res.status}）`);
    if (!res.ok) return null; // the key may still work; some providers have no model list
    const body = (await res.json().catch(() => ({}))) as { has_more?: boolean; last_id?: string };
    all.push(...modelsOf(body));
    if (!body.has_more || !body.last_id) break;
    after = body.last_id;
  }
  return all;
}

/** The ids of the models a key can use (listModelInfo). */
export async function listModels(p: Provider, key: string, s: ProviderSettings, signal?: AbortSignal): Promise<string[]> {
  return (await listModelInfo(p, key, s, signal)).models.map((m) => m.id);
}
