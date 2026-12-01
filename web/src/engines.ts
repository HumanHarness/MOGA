// agent/engines.ts in the browser (DP9). The desktop engines start Claude Code, Codex or an MCP server as processes; a
// tab can do none of that. Here the one engine is the person's own model (providers.ts), run with the AI SDK, and its
// tools are MOGA's operations called in the tab: the same names, descriptions and schemas the MCP server gives.
import { jsonSchema, stepCountIs, streamText, tool, type ToolSet } from 'ai';
import type { Context } from '../../ops/context.ts';
import { languageModel, loadSettings, modelOf, providerOf, ready, visionOf } from './providers.ts';

export type EngineId = 'claude' | 'codex' | 'deepseek';
export type ToolCall = { name: string; input?: unknown; ok?: boolean };
export type TurnEvent = { kind: 'text'; text: string } | { kind: 'tool'; call: ToolCall };
export type TurnInput = {
  system: string;
  prompt: string;
  session?: string;
  conversation: string;
  turn?: string;
  projectDir: string;
  repo: string;
  signal?: AbortSignal;
};
export type TurnResult = { text: string; session?: string; tools: ToolCall[]; model?: string };
export type Engine = {
  id: EngineId;
  label: string;
  available(): { ok: boolean; detail: string };
  turn(i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult>;
};

type Registry = {
  operations: { name: string; description: string; input: object; image?: boolean }[];
  run(name: string, input: unknown, ctx: Context): Promise<unknown>;
};
let bound: { registry: Registry; ctx: () => Context; readFile: (rel: string) => Uint8Array } | null = null;
/** The Studio hands the engine its registry and context once they exist (the registry imports this module). */
export function bindEngine(b: typeof bound) {
  bound = b;
}

/** Operations a tab cannot run, or that are about the person's machine rather than this project. */
export const DESKTOP_ONLY = new Set([
  'render',
  'preview',
  'jobs',
  'cancel',
  'ci',
  'compare',
  'judge',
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
]);

const desktop = (label: string, id: EngineId): Engine => ({
  id,
  label,
  available: () => ({ ok: false, detail: '需要 MOGA 桌面版（它在你的电脑上启动这个 Agent）' }),
  turn: () => Promise.reject(new Error(`${label} 需要 MOGA 桌面版`)),
});

const own: Engine = {
  id: 'deepseek',
  get label() {
    const s = loadSettings();
    return `${providerOf(s).label} · ${modelOf(s)}`;
  },
  available() {
    const s = loadSettings();
    return ready(s) ? { ok: true, detail: providerOf(s).label } : { ok: false, detail: '先选一个模型服务并填入 API key' };
  },
  async turn(i, on) {
    if (!bound) throw new Error('the Studio has not started the engine yet');
    const { registry, ctx, readFile } = bound;
    const s = loadSettings();
    const vision = visionOf(s);
    const calls: ToolCall[] = [];
    const tools: ToolSet = {};
    for (const o of registry.operations) {
      if (DESKTOP_ONLY.has(o.name)) continue;
      tools[o.name] = tool({
        description: o.description,
        inputSchema: jsonSchema(o.input as Parameters<typeof jsonSchema>[0]),
        execute: async (input) => {
          const call: ToolCall = { name: o.name, input };
          calls.push(call);
          on({ kind: 'tool', call });
          try {
            const result = await registry.run(o.name, input, { ...ctx(), surface: 'mcp' });
            call.ok = true;
            return result;
          } catch (e) {
            call.ok = false;
            return { error: (e as Error).message };
          }
        },
        // a model that can see gets the frames a still returns, like the MCP server sends them
        ...(o.image && vision
          ? {
              toModelOutput: (output: unknown) => {
                const files = (Array.isArray(output) ? output : [output]).map((r) => (r as { file?: string })?.file).filter((f): f is string => !!f);
                return {
                  type: 'content' as const,
                  value: [
                    { type: 'text' as const, text: JSON.stringify(output) },
                    ...files.slice(0, 4).map((f) => ({ type: 'media' as const, mediaType: 'image/png', data: base64(readFile(f)) })),
                  ],
                };
              },
            }
          : {}),
      });
    }
    const result = streamText({
      model: languageModel(s, i.conversation),
      system: i.system + WEB_NOTE,
      prompt: i.prompt,
      tools,
      stopWhen: stepCountIs(24),
      abortSignal: i.signal,
    });
    let text = '';
    let part = '';
    const flush = () => {
      if (!part.trim()) return (part = '');
      text += (text ? '\n\n' : '') + part.trim();
      on({ kind: 'text', text: part.trim() });
      part = '';
    };
    for await (const e of result.fullStream) {
      if (e.type === 'text-delta') part += e.text;
      else if (e.type === 'text-end' || e.type === 'finish-step') flush();
      else if (e.type === 'error') throw e.error instanceof Error ? e.error : new Error(String((e.error as { message?: string })?.message ?? e.error));
    }
    flush();
    return { text, tools: calls, model: modelOf(s) };
  },
};

// what is different in a tab, so the agent does not reach for what is not there
const WEB_NOTE = `
This is MOGA's web version: everything runs in the person's browser. Rendering video (render, preview, sheet), references and the judge are not available here; look at frames with still and check with lint, motion and layers_at. The person exports the video themselves with the Export button. When a <repository> block is given, it is the project the video is about: tell its story truthfully, use its own words and the pictures imported into media/ (image layers, src "/media/<file>"), and never invent features. To make a new video, start from new_composition, look at list_components, list_motion and taste, then build scenes with put_composition or patch_composition.`;

function base64(b: Uint8Array): string {
  let s = '';
  for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode(...b.subarray(k, k + 0x8000));
  return btoa(s);
}

export const ENGINES: Record<EngineId, Engine> = {
  deepseek: own,
  claude: desktop('Claude Code', 'claude'),
  codex: desktop('Codex', 'codex'),
};
