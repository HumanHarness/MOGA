// The model services the api engine answers with on the person's own key, and the panels a project adds to the Studio.
// The inputs the operation registry and the Studio's Hono client share for list_providers, set_provider, list_models,
// remove_model, remove_provider and list_plugins, and what each answers.

/** Every model service agent/providers.ts knows, by id, in its order (test/model-rpc.test.ts keeps them one). */
export const PROVIDER_IDS = [
  'deepseek',
  'opencode-go',
  'openrouter',
  'anthropic',
  'openai',
  'gemini',
  'xai',
  'groq',
  'mistral',
  'moonshot',
  'zhipu',
  'qwen',
  'siliconflow',
  'volcengine',
  'modelarts',
  'together',
  'fireworks',
  'ollama',
  'lmstudio',
  'custom',
] as const;
/** The custom services after the first (`custom`), as agent/providers.ts names them (test/model-rpc.test.ts keeps them
 * one). */
export const MORE_CUSTOM_IDS = ['custom-2', 'custom-3', 'custom-4', 'custom-5', 'custom-6', 'custom-7', 'custom-8', 'custom-9'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number] | (typeof MORE_CUSTOM_IDS)[number];
/** A custom service: `custom` or one after it. */
export const isCustom = (id: string | undefined | null) => id === 'custom' || (MORE_CUSTOM_IDS as readonly string[]).includes(id ?? '');
const PROVIDER_ID = { enum: [...PROVIDER_IDS, ...MORE_CUSTOM_IDS] } as const;

export const modelInputs = {
  list_providers: { type: 'object', properties: {} },
  set_provider: {
    type: 'object',
    required: ['provider'],
    properties: {
      provider: PROVIDER_ID,
      key: { type: 'string', description: 'The API key; leave out to keep the one saved' },
      model: { type: 'string' },
      url: { type: 'string', description: 'For custom: the base URL, …/v1' },
    },
  },
  list_models: {
    type: 'object',
    required: ['provider'],
    properties: {
      provider: PROVIDER_ID,
      key: { type: 'string', description: 'A key to try instead of the saved one; it is not saved' },
      url: { type: 'string', description: 'For custom: the base URL, …/v1, instead of the saved one' },
      q: { type: 'string', description: 'Only models whose id or name contains these words' },
    },
  },
  remove_model: {
    type: 'object',
    required: ['provider', 'model'],
    properties: { provider: PROVIDER_ID, model: { type: 'string' } },
  },
  remove_provider: {
    type: 'object',
    required: ['provider'],
    properties: { provider: PROVIDER_ID },
  },
  list_plugins: { type: 'object', properties: {} },
} as const;

/** A model service as Settings lists it: whether it has a key (never the key), its model and the ones it suggests. */
export type ProviderRow = {
  id: string;
  label: string;
  keyUrl: string | null;
  hasKey: boolean;
  model: string | null;
  models: string[];
  url?: string;
  /** The environment variable its key can come from. */
  env?: string;
  /** Where the key it has came from: saved here, or that environment variable. */
  keyFrom?: 'saved' | 'env' | null;
  /** It runs on this computer and needs no key. */
  local?: boolean;
  /** Model ids added by hand (add_model): listed first among its models, to switch between. */
  added?: string[];
  /** A model it serves free on a key anyone can make (agent/providers.ts): offered first in the setup card. */
  free?: { model: string; limits: string };
};
/** What a service still needs before the api engine can answer with it. */
export type Need = 'service' | 'key' | 'url' | 'model';
/** A model as the service lists it, with its display name where it gives one. */
export type ModelInfo = { id: string; name?: string };
/** A panel a project adds to the Studio (plugins/<id>/plugin.json). */
export type Plugin = { id: string; title: string; icon: string; place: 'side' | 'sub'; order: number; url: string };

export type ModelResults = {
  list_providers: { active: string | null; providers: ProviderRow[] };
  /** The service saved and made active: its model, the models its key can use, and what it still needs. */
  set_provider: { provider: string; model: string | null; models: string[]; ready: boolean; need?: Need };
  /** live: read from the service itself; otherwise its suggested models. */
  list_models: { provider: string; live: boolean; model: string | null; models: ModelInfo[] };
  remove_model: { provider: string; added: string[]; model: string | null };
  /** A custom service forgotten: its address, key and models. The active service after it, if any is left. */
  remove_provider: { provider: string; active: string | null };
  list_plugins: Plugin[];
};
