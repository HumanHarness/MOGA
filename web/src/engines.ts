// agent/engines.ts in the browser (DP9). The desktop engines start Claude Code, Codex or an MCP server as processes; a
// tab can do none of that. Here the one engine is `api`, the model service the person set up in Settings
// (agent/providers.ts), run by the same loop as on the desktop (agent/api-chat.ts); its tools are MOGA's operations
// called in the tab, with the names, descriptions and schemas the MCP server gives, and the file tools (read, write,
// edit, ls, find, grep) over the project in browser storage; no bash, as a tab has no shell. Services a page cannot call
// directly go through this site's relay (worker.ts).
import type { Context } from '../../ops/context.ts';
import { apiTurn, type Tools } from '../../agent/api-chat.ts';
import { fileTools, joinTools } from '../../agent/files.ts';
import { askTools } from '../../agent/ask.ts';
import { active, listModels, readProviders, route } from '../../agent/providers.ts';

export type EngineId = 'api' | 'claude' | 'codex' | 'deepseek';
export type { Ask, ToolCall, TurnEvent, TurnInput, TurnResult } from '../../agent/turn.ts';
import type { TurnEvent, TurnInput, TurnResult } from '../../agent/turn.ts';
import { say } from './words.ts';
export type EngineModel = { id: string; name: string; description?: string; isDefault?: boolean };
export type Engine = {
  id: EngineId;
  label: string;
  available(provider?: string): { ok: boolean; detail: string };
  models(): Promise<EngineModel[]>;
  catalog?(): Promise<{ billing?: 'subscription' | 'key'; plan?: string; models: EngineModel[] }>;
  turn(i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult>;
};

type Registry = {
  operations: { name: string; description: string; input: object }[];
  run(name: string, input: unknown, ctx: Context): Promise<unknown>;
};
let bound: { registry: Registry; ctx: (projectDir?: string) => Context } | null = null;
/** MOGA in the tab hands the engine its registry and context once they exist (the registry imports this module). */
export function bindEngine(b: typeof bound) {
  bound = b;
}

route.via = (p) => (p.browser ? null : `${location.origin}/relay/${p.id}`);

/** Operations a tab cannot run, or that are about the person's machine rather than this project. */
export const DESKTOP_ONLY = new Set([
  'render',
  'reveal',
  'preview',
  'jobs',
  'cancel',
  'ci',
  'compare',
  'sheet',
  'reference_frame',
  'link_reference',
  'guard_example',
  'list_projects',
  'open_project',
  'indexed_folders',
  'index_folder',
  'export_project',
  'new_project',
  'import_item',
  'update_original',
  'export_item',
  'show_in_studio',
  'list_plugins',
  // the conversation is this engine's own
  'new_chat',
  'chat_send',
  'stop_chat',
  'delete_chat',
  'rename_chat',
  'list_chats',
  'get_chat',
  'list_engines',
  'list_agent_models',
  // keys are the person's to give, in Settings
  'list_providers',
  'list_models',
  'set_provider',
]);

function registryTools(projectDir: string): Tools {
  if (!bound) throw new Error('MOGA has not started in this tab yet');
  const { registry, ctx } = bound;
  return {
    list: async () =>
      registry.operations.filter((o) => !DESKTOP_ONLY.has(o.name)).map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })),
    async call(name, input) {
      if (DESKTOP_ONLY.has(name)) return { ok: false, text: `${name} is not available in MOGA's web version` };
      try {
        return { ok: true, text: JSON.stringify(await registry.run(name, input, { ...ctx(projectDir), surface: 'mcp', lintAtEnd: true })) };
      } catch (e) {
        return { ok: false, text: (e as Error).message };
      }
    },
    close() {},
  };
}

const desktop = (label: string, id: EngineId): Engine => ({
  id,
  label,
  available: () => ({ ok: false, detail: say('web.needs_desktop') }),
  models: async () => [],
  turn: () => Promise.reject(new Error(say('web.needs_desktop_engine', { label }))),
});

const api: Engine = {
  id: 'api',
  get label() {
    const a = active();
    return 'missing' in a ? '自己的模型' : `${a.provider.label} · ${a.model}`;
  },
  available: (provider?: string) => {
    const a = active(readProviders(), provider);
    return 'missing' in a ? { ok: false, detail: a.missing } : { ok: true, detail: a.provider.label };
  },
  async models() {
    const a = active();
    if ('missing' in a) return [];
    const ids = await listModels(a.provider, a.key, readProviders()).catch(() => [a.model]);
    return [a.model, ...ids.filter((m) => m !== a.model)].map((id, n) => ({ id, name: id, ...(n === 0 ? { isDefault: true } : {}) }));
  },
  async turn(i, on) {
    const a = active(readProviders(), i.provider);
    if ('missing' in a) throw new Error(a.missing);
    return apiTurn(
      { url: a.url, key: a.key, model: i.model ?? a.model, provider: a.provider.id, headers: a.headers },
      joinTools(joinTools(registryTools(i.projectDir), fileTools(i)), askTools(i)),
      { ...i, system: i.system + WEB_NOTE },
      on,
    );
  },
};

// what is different in a tab, so the agent does not reach for what is not there
const WEB_NOTE = `
This is MOGA's web version: everything runs in the person's browser. Rendering video (render), a grid of frames (look with from/to), and references are not available here; see a frame with look at one t and check with lint, motion and elements_at (t, a list of times, or t and to for a stretch such as a transition: which layer ids are on screen and where). There is no shell and MOGA's own source is not here: what a transition type does is in taste, and a code rule (lint/<id>.ts) is plain JavaScript. The person exports the video themselves with the Export button. When the person gives a website address, take it first with add_site (it opens on this site's browsers and keeps its screens and design values under sites/), then build in its style from those values and its own words. When a <repository> block is given, it is the project the video is about: tell its story truthfully, use its own words and the pictures imported into media/ (image layers, src "/media/<file>"), and never invent features. To make a new video, start from new_composition, look at list_components, list_motion and taste, then build it (nesting a composition for each stretch with its own background, camera or transition) with put_composition or patch_composition.`;

export const ENGINES: Record<EngineId, Engine> = {
  api,
  claude: desktop('Claude Code', 'claude'),
  codex: desktop('Codex', 'codex'),
  deepseek: desktop('DeepSeek（OPENCODE_GO_API_KEY）', 'deepseek'),
};
