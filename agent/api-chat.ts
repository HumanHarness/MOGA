// One conversation turn on an OpenAI-compatible chat completions API (DP8): the `api` engine (a provider the person
// brought a key for) and DeepSeek on OpenCode Go both run it. MOGA's operations reach the model as functions from a
// tool source: the MCP server on the desktop, the registry itself in the web version.
import type { ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
import { fromCompletion } from '../ops/usage.ts';

export type Tool = { name: string; description?: string; inputSchema: unknown };
export type Tools = { list(): Promise<Tool[]>; call(name: string, input: unknown): Promise<{ ok: boolean; text: string }>; close(): void };
/** `provider` names the service in the usage ledger (a ProviderId). */
export type Api = { url: string; key: string; model: string; provider: string; headers?: Record<string, string> };

type Msg = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
  reasoning_content?: string;
};
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});
const STEPS = 24;

export async function apiTurn(api: Api, tools: Tools, i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult> {
  try {
    const list = await tools.list();
    const fns = list.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
    const messages: Msg[] = [
      { role: 'system', content: i.system },
      { role: 'user', content: i.prompt },
    ];
    const calls: ToolCall[] = [];
    let text = '';
    const usage = { input: 0, output: 0 };
    for (let step = 0; step < STEPS; step++) {
      if (i.signal?.aborted) throw new Error('stopped');
      const res = await fetch(`${api.url}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${api.key}`,
          'x-opencode-session': `moga-chat-${i.conversation}`,
          ...api.headers,
        },
        body: JSON.stringify({ model: api.model, messages, tools: fns, tool_choice: 'auto' }),
        signal: i.signal,
      });
      const body = rec(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(`${api.model} answered ${res.status}: ${rec(body.error).message ?? JSON.stringify(body).slice(0, 300)}`);
      const used = fromCompletion(api.provider, String(body.model || api.model), body.usage);
      if (used) on({ kind: 'usage', usage: used, billing: used.billing ?? 'key' });
      const msg = rec(rec(body.choices?.[0]).message);
      usage.input += Number(rec(body.usage).prompt_tokens) || 0;
      usage.output += Number(rec(body.usage).completion_tokens) || 0;
      if (msg.reasoning_content) on({ kind: 'thinking', text: msg.reasoning_content });
      // DeepSeek's thinking models want their reasoning back with the tool calls it led to
      messages.push({
        role: 'assistant',
        content: msg.content ?? null,
        ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}),
        ...(msg.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}),
      });
      if (msg.content) {
        text += (text ? '\n\n' : '') + msg.content;
        on({ kind: 'text', text: msg.content });
      }
      if (!msg.tool_calls?.length) return { text, tools: calls, model: api.model, usage };
      for (const tc of msg.tool_calls) {
        let input: unknown = {};
        try {
          input = JSON.parse(tc.function.arguments || '{}');
        } catch {
          // the model sent broken arguments: the tool reports it
        }
        const r = await tools.call(tc.function.name, input).catch((e: Error) => ({ ok: false, text: e.message }));
        const call = { name: tc.function.name, input, ok: r.ok };
        calls.push(call);
        on({ kind: 'tool', call });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: r.text.slice(0, 20000) || '(no output)' });
      }
    }
    return { text: text || `(stopped after ${STEPS} tool steps)`, tools: calls, model: api.model, usage };
  } finally {
    tools.close();
  }
}
