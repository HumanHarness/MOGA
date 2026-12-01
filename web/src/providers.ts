// The person's own model (DP9): pick a provider, paste its key, pick a model. Calls go from the tab straight to the
// provider; the few that do not allow that (no CORS) go through our stateless relay (worker.ts), which keeps nothing.
// The list follows ClipCombo's BYOK presets. Keys stay in this tab unless the person asks to remember them.
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel } from 'ai';

export type ProviderId = 'deepseek' | 'opencode-go' | 'openrouter' | 'anthropic' | 'openai' | 'gemini' | 'custom';
export type Provider = {
  id: ProviderId;
  label: string;
  kind: 'openai' | 'anthropic';
  baseUrl: string;
  keyUrl?: string;
  /** Through our relay: the provider sends no CORS headers. */
  relayed?: boolean;
  models: string[];
  vision?: (model: string) => boolean;
  hint: string;
};

const relay = (name: string) => new URL(`relay/${name}`, document.baseURI).href.replace(/\/$/, '');

export const PROVIDERS: Provider[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    hint: '直接从浏览器调用 DeepSeek，不经过我们。',
  },
  {
    id: 'opencode-go',
    label: 'OpenCode Go',
    kind: 'openai',
    baseUrl: relay('opencode-go'),
    keyUrl: 'https://opencode.ai/auth',
    relayed: true,
    models: ['deepseek-v4.1-flash', 'deepseek-v4.1-pro', 'kimi-k3', 'glm-5.1'],
    hint: 'OpenCode Go 不允许浏览器直连，经过我们的无状态转发（不存储、不记录）。',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/settings/keys',
    models: ['deepseek/deepseek-chat', 'anthropic/claude-sonnet-4.5', 'openai/gpt-5-mini', 'google/gemini-2.5-flash'],
    vision: (m) => !m.startsWith('deepseek/'),
    hint: '一个 key 用很多家模型，直接从浏览器调用。',
  },
  {
    id: 'anthropic',
    label: 'Claude（API key）',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-6'],
    vision: () => true,
    hint: 'Anthropic API key，直接从浏览器调用。Claude 订阅要用桌面版。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    models: ['gpt-5-mini', 'gpt-5'],
    vision: () => true,
    hint: '直接从浏览器调用 OpenAI。',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    vision: () => true,
    hint: 'Gemini 的 OpenAI 兼容接口，直接从浏览器调用。',
  },
  {
    id: 'custom',
    label: '其它（OpenAI 兼容）',
    kind: 'openai',
    baseUrl: '',
    models: [],
    hint: '任何允许浏览器跨域的 OpenAI 兼容接口。',
  },
];

export type Settings = {
  provider: ProviderId;
  keys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;
  customUrl?: string;
  remember: boolean;
};
const KEY = 'moga.web.model';
const blank: Settings = { provider: 'deepseek', keys: {}, models: {}, remember: false };

function read(store: Storage): Partial<Settings> {
  try {
    return JSON.parse(store.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}
export function loadSettings(): Settings {
  return { ...blank, ...read(localStorage), ...read(sessionStorage) };
}
export function saveSettings(s: Settings) {
  try {
    // keys stay in this tab unless the person asked to remember them
    sessionStorage.setItem(KEY, JSON.stringify(s));
    if (s.remember) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.setItem(KEY, JSON.stringify({ ...s, keys: {} }));
  } catch {}
}

export const providerOf = (s: Settings) => PROVIDERS.find((p) => p.id === s.provider) ?? PROVIDERS[0];
export const baseUrlOf = (s: Settings) => (s.provider === 'custom' ? (s.customUrl || '').replace(/\/$/, '') : providerOf(s).baseUrl);
export const modelOf = (s: Settings) => s.models[s.provider] || providerOf(s).models[0] || '';
export const keyOf = (s: Settings) => (s.keys[s.provider] || '').trim();
export const ready = (s: Settings) => !!keyOf(s) && !!modelOf(s) && !!baseUrlOf(s);

/** The models a key can use, from the provider's own list; the preset list when it has none. */
export async function listModels(s: Settings): Promise<string[]> {
  const p = providerOf(s);
  const key = keyOf(s);
  if (!key) return p.models;
  try {
    const r = await fetch(`${baseUrlOf(s)}/models`, {
      headers:
        p.kind === 'anthropic'
          ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
          : { authorization: `Bearer ${key}` },
    });
    if (!r.ok) return p.models;
    const body = (await r.json()) as { data?: { id: string }[] };
    const ids = (body.data ?? []).map((m) => m.id).filter(Boolean);
    return ids.length ? ids : p.models;
  } catch {
    return p.models;
  }
}

/** DeepSeek's thinking mode wants reasoning_content echoed on assistant turns with tool calls (as in ClipCombo). */
function deepseekFetch(base: typeof fetch): typeof fetch {
  return (input, init) => {
    if (typeof init?.body !== 'string' || !String(input).includes('/chat/completions')) return base(input, init);
    try {
      const body = JSON.parse(init.body) as { messages?: Record<string, unknown>[] };
      body.messages = body.messages?.map((m) =>
        m.role === 'assistant' && Array.isArray(m.tool_calls) && typeof m.reasoning_content !== 'string' ? { ...m, reasoning_content: '' } : m,
      );
      return base(input, { ...init, body: JSON.stringify(body) });
    } catch {
      return base(input, init);
    }
  };
}

export function languageModel(s: Settings, session: string): LanguageModel {
  const p = providerOf(s);
  const key = keyOf(s);
  if (!key) throw new Error('先在右上角选一个模型服务并填入 API key');
  const model = modelOf(s);
  if (p.kind === 'anthropic')
    return createAnthropic({ apiKey: key, baseURL: baseUrlOf(s), headers: { 'anthropic-dangerous-direct-browser-access': 'true' } })(model);
  const ds = s.provider === 'deepseek' || model.includes('deepseek');
  const f = globalThis.fetch.bind(globalThis);
  return createOpenAI({
    apiKey: key,
    baseURL: baseUrlOf(s),
    headers: p.relayed ? { 'x-opencode-session': `moga-web-${session}` } : undefined,
    fetch: ds ? deepseekFetch(f) : f,
  }).chat(model);
}

export const visionOf = (s: Settings) => providerOf(s).vision?.(modelOf(s)) ?? false;
