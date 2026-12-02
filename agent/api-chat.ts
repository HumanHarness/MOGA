// One conversation turn on an OpenAI-compatible chat completions API (DP8): the `api` engine (a provider the person
// brought a key for) and DeepSeek on OpenCode Go both run it. MOGA's operations reach the model as functions from a
// tool source: the MCP server on the desktop, the registry itself in the web version.
import type { ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
import { fromCompletion } from '../ops/usage.ts';
import { LOAD, toolset } from './toolset.ts';
import { compactResult } from './results.ts';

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
const STEPS = 48;

// A busy service (429) or one that failed for a moment (5xx) is asked again, waiting as it says (Retry-After) or longer
// each time, before the turn gives up: a long turn makes dozens of requests, and one refused should not end it.
export const RETRY = { tries: 8, ms: 2000 };
async function post(send: () => Promise<Response>, signal?: AbortSignal): Promise<Response> {
  for (let n = 1; ; n++) {
    const res = await send();
    if ((res.status !== 429 && res.status < 500) || n >= RETRY.tries || signal?.aborted) return res;
    const after = Number(res.headers.get('retry-after'));
    const wait = Math.min(60_000, Number.isFinite(after) && after > 0 ? after * 1000 : RETRY.ms * 2 ** (n - 1));
    await res.body?.cancel().catch(() => {});
    await new Promise((r) => setTimeout(r, wait));
  }
}

export async function apiTurn(api: Api, tools: Tools, i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult> {
  try {
    // the operations editing needs, the rest one line each until the model loads them (toolset.ts)
    const set = toolset(await tools.list(), i.prompt);
    const messages: Msg[] = [
      { role: 'system', content: i.system },
      { role: 'user', content: i.prompt },
    ];
    const calls: ToolCall[] = [];
    let text = '';
    for (let step = 0; step < STEPS; step++) {
      if (i.signal?.aborted) throw new Error('stopped');
      const res = await post(
        () =>
          fetch(`${api.url}/chat/completions`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${api.key}`,
              'x-opencode-session': `moga-chat-${i.conversation}`,
              ...api.headers,
            },
            body: JSON.stringify({ model: api.model, messages, tools: set.functions(), tool_choice: 'auto' }),
            signal: i.signal,
          }),
        i.signal,
      );
      const body = rec(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(`${api.model} answered ${res.status}: ${rec(body.error).message ?? JSON.stringify(body).slice(0, 300)}`);
      const used = fromCompletion(api.provider, String(body.model || api.model), body.usage);
      if (used) on({ kind: 'usage', usage: used, billing: used.billing ?? 'key' });
      const msg = rec(rec(body.choices?.[0]).message);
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
      if (!msg.tool_calls?.length) return { text, tools: calls, model: api.model };
      for (const tc of msg.tool_calls) {
        let input: unknown = {};
        try {
          input = JSON.parse(tc.function.arguments || '{}');
        } catch {
          // the model sent broken arguments: the tool reports it
        }
        const name = String(tc.function.name);
        if (name === LOAD) {
          const names = Array.isArray(rec(input).names) ? (rec(input).names as unknown[]).map(String) : [];
          const r = set.load(names);
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: `loaded: ${r.loaded.join(', ') || '(already loaded)'}${r.unknown.length ? `; no such operation: ${r.unknown.join(', ')}` : ''}`,
          });
          continue;
        }
        // an operation called before it was loaded runs, and is sent from the next step on
        if (set.has(name)) set.load([name]);
        const r = await tools.call(name, input).catch((e: Error) => ({ ok: false, text: e.message }));
        const call = { name, input, ok: r.ok };
        calls.push(call);
        on({ kind: 'tool', call });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: compactResult(name, r.text) || '(no output)' });
      }
    }
    return { text: text || `(stopped after ${STEPS} tool steps)`, tools: calls, model: api.model };
  } finally {
    tools.close();
  }
}
