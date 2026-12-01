// Model providers a person brings their own key for (DP8): the `api` engine runs a conversation on whichever one they
// set up, in the desktop Studio and on the web alike. Every provider here speaks the OpenAI chat completions protocol
// with tool calls (Anthropic and Gemini through their compatibility endpoints), so one loop (api-chat.ts) serves all.
// The choice and the keys are kept in the MOGA home (providers.json), never in a project.
import fs from 'node:fs';
import path from 'node:path';
import { home } from '../ops/projects.ts';

export type ProviderId = 'deepseek' | 'opencode-go' | 'openrouter' | 'anthropic' | 'openai' | 'gemini' | 'custom';
export type Provider = {
  id: ProviderId;
  label: string;
  /** The OpenAI-compatible base URL (…/v1). */
  url: string;
  /** Where a person makes a key. */
  keyUrl?: string;
  /** Models offered before the provider's own list is read; the first is the default. */
  models: string[];
  /** A web page may call it directly (CORS); otherwise the web version goes through its relay (web/worker.ts). */
  browser: boolean;
  /** Extra headers it wants. */
  headers?: Record<string, string>;
};

export const PROVIDERS: Provider[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    url: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    browser: true,
  },
  {
    id: 'opencode-go',
    label: 'OpenCode Go',
    url: 'https://opencode.ai/inference/go/v1',
    keyUrl: 'https://opencode.ai/auth',
    models: ['deepseek-v4.1-flash', 'deepseek-v4.1-pro', 'kimi-k3', 'glm-5.1'],
    browser: false,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/settings/keys',
    models: ['deepseek/deepseek-v4.1-flash', 'anthropic/claude-sonnet-5.5', 'openai/gpt-5.5', 'google/gemini-3-pro'],
    browser: true,
    headers: { 'x-title': 'MOGA' },
  },
  {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    url: 'https://api.anthropic.com/v1',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
    browser: false,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    url: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    models: ['gpt-5.5', 'gpt-5.5-mini'],
    browser: true,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    models: ['gemini-3-pro', 'gemini-3-flash'],
    browser: false,
  },
  { id: 'custom', label: '自定义（OpenAI 兼容）', url: '', models: [], browser: true },
];
export const providerOf = (id: string): Provider | undefined => PROVIDERS.find((p) => p.id === id);

export type ProviderSettings = {
  /** The provider the `api` engine runs on. */
  active?: ProviderId;
  keys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;
  /** The custom provider's base URL. */
  url?: string;
};

const file = () => path.join(home(), 'providers.json');
export function readProviders(): ProviderSettings {
  try {
    return { keys: {}, models: {}, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {
    return { keys: {}, models: {} };
  }
}
export function writeProviders(s: ProviderSettings) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
}

/** Where requests for a provider go: its own URL, or on the web the relay for the ones a page cannot call. */
export const route = { via: null as null | ((p: Provider) => string | null) };
export function endpoint(p: Provider, s: ProviderSettings): string {
  const own = p.id === 'custom' ? (s.url ?? '') : p.url;
  return (route.via?.(p) ?? own).replace(/\/$/, '');
}

export type Active = { provider: Provider; key: string; model: string; url: string; headers: Record<string, string> };
/** The provider the `api` engine would use now, with its key and model, or why there is none. */
export function active(s = readProviders()): Active | { missing: string } {
  const p = s.active && providerOf(s.active);
  if (!p) return { missing: '还没选模型服务：在设置里选一家，填上 key' };
  const key = s.keys[p.id] ?? (p.id === 'opencode-go' ? process.env.OPENCODE_GO_API_KEY : undefined);
  if (!key) return { missing: `${p.label} 还没有 key` };
  const url = endpoint(p, s);
  if (!url) return { missing: '自定义服务还没有地址' };
  const model = s.models[p.id] ?? p.models[0];
  if (!model) return { missing: `${p.label} 还没选模型` };
  return { provider: p, key, model, url, headers: { ...p.headers } };
}

/** The models a key can use, from the provider's own list; a key the provider refuses is an error. */
export async function listModels(p: Provider, key: string, s: ProviderSettings, signal?: AbortSignal): Promise<string[]> {
  const res = await fetch(`${endpoint(p, s)}/models`, { headers: { authorization: `Bearer ${key}`, ...p.headers }, signal });
  if (res.status === 401 || res.status === 403) throw new Error(`${p.label} 不认这个 key（${res.status}）`);
  if (!res.ok) return p.models; // the key may still work; some providers have no model list
  const body = (await res.json().catch(() => ({}))) as { data?: { id: string }[] };
  const ids = (body.data ?? []).map((m) => m.id).filter(Boolean);
  return ids.length ? ids : p.models;
}
