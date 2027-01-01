// agent/engines.ts in the browser (DP9). The desktop engines start Claude Code, Codex or an MCP server as processes; a
// tab can do none of that. Here the one engine is `api`, the model service the person set up in Settings
// (agent/providers.ts), run by the same loop as on the desktop (agent/api-chat.ts); its tools are MOGA's operations
// called in the tab, with the names, descriptions and schemas the MCP server gives, and the file tools (read, write,
// edit, ls, find, grep) over the project in browser storage; no bash, as a tab has no shell. Services a page cannot call
// directly go through this site's relay (worker.ts).
import type { captureEdits, acknowledgement } from './acknowledge.ts';
import { Unconfirmed } from '../../core/unconfirmed.ts';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import type { Context } from '../../ops/context.ts';
import { apiTurn, type Tools } from '../../agent/api-chat.ts';
import { fileTools, joinTools } from '../../agent/files.ts';
import { askTools } from '../../agent/ask.ts';
import { active, listModels, readProviders, route } from '../../agent/providers.ts';

export type EngineId = 'api' | 'claude' | 'codex' | 'deepseek';
export type { Ask, ToolCall, TurnEvent, TurnInput, TurnResult } from '../../agent/turn.ts';
import type { Image, TurnEvent, TurnInput, TurnResult } from '../../agent/turn.ts';
import { say } from './words.ts';
import { WEB_NOTE, webRefusal, webTool } from '../../agent/web-note.ts';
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
  operations: { name: string; description: string; input: object; image?: boolean }[];
  run(name: string, input: unknown, ctx: Context): Promise<unknown>;
};
let bound: {
  registry: Registry;
  edit: ReturnType<typeof captureEdits>;
  confirm: ReturnType<typeof acknowledgement>;
  ctx: (projectDir?: string) => Context;
} | null = null;
/** MOGA in the tab hands the engine its registry and context once they exist (the registry imports this module). */
export function bindEngine(b: typeof bound) {
  bound = b;
}

route.via = (p) => (p.browser ? null : `${location.origin}/relay/${p.id}${p.relayPath ?? ''}`);

/** The pictures an operation that shows something answers with (look), as mcp/server.ts sends them: without them a
 * model that can see is told only where the picture was written. */
function pictures(result: unknown, dir: string): Image[] {
  return (Array.isArray(result) ? result : [result])
    .map((r) => (r as { file?: string } | null)?.file)
    .filter((f): f is string => !!f && fs.existsSync(path.resolve(dir, f)))
    .slice(0, 4)
    .map((f) => ({
      mimeType: /\.jpe?g$/i.test(f) ? 'image/jpeg' : 'image/png',
      data: Buffer.from(fs.readFileSync(path.resolve(dir, f)) as Uint8Array).toString('base64'),
    }));
}

function registryTools(projectDir: string, by?: { chat: string; message: string }): Tools {
  if (!bound) throw new Error('MOGA has not started in this tab yet');
  const { registry, ctx } = bound;
  return {
    list: async () =>
      registry.operations.flatMap((o) => {
        const inputSchema = webTool(o.name, o.input);
        return inputSchema ? [{ name: o.name, description: o.description, inputSchema }] : [];
      }),
    async call(name, input) {
      const refused = webRefusal(name, input);
      if (refused) return { ok: false, text: refused };
      try {
        const c = ctx(projectDir);
        const result = await registry.run(name, input, { ...c, surface: 'mcp', lintAtEnd: true, ...(name === 'hub_import' && by ? { by } : {}) });
        return {
          ok: true,
          text: JSON.stringify(result),
          images: registry.operations.find((o) => o.name === name)?.image ? pictures(result, c.project.dir) : undefined,
        };
      } catch (e) {
        if (e instanceof Unconfirmed) return { ok: true, text: JSON.stringify({ applied: true, saved: false, warning: e.message, result: e.result }) };
        return { ok: false, text: (e as Error).message };
      }
    },
    close() {},
  };
}

function webFiles(i: TurnInput): Tools {
  const files = fileTools(i);
  const { edit, confirm } = bound!;
  return {
    ...files,
    async call(name, input) {
      if (name !== 'write' && name !== 'edit') return files.call(name, input);
      const { result, changes } = await edit(() => files.call(name, input));
      if (result.ok) {
        try {
          await confirm(result, changes);
        } catch (e) {
          if (!(e instanceof Unconfirmed)) throw e;
          return { ...result, text: result.text + '\n' + e.message };
        }
      }
      return result;
    },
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
      joinTools(
        joinTools(registryTools(i.projectDir, i.conversation && i.turn ? { chat: i.conversation, message: i.turn } : undefined), webFiles(i)),
        askTools(i),
      ),
      { ...i, system: i.system + WEB_NOTE },
      on,
    );
  },
};

export const ENGINES: Record<EngineId, Engine> = {
  api,
  claude: desktop('Claude Code', 'claude'),
  codex: desktop('Codex', 'codex'),
  // a chat that fell back to DeepSeek (no model service set when it began, ops/registry/chats.ts) runs on the one set
  // since, or says what is missing: in a tab DeepSeek is reached as a model service (OpenCode Go)
  deepseek: { ...desktop('DeepSeek（OPENCODE_GO_API_KEY）', 'deepseek'), turn: (i, on) => api.turn(i, on) },
};
