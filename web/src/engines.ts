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
import { DESKTOP_ONLY, WEB_NOTE } from '../../agent/web-note.ts';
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

export const ENGINES: Record<EngineId, Engine> = {
  api,
  claude: desktop('Claude Code', 'claude'),
  codex: desktop('Codex', 'codex'),
  deepseek: desktop('DeepSeek（OPENCODE_GO_API_KEY）', 'deepseek'),
};
