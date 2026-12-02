// One conversation turn on an OpenAI-compatible chat completions API (DP8): the `api` engine (a provider the person
// brought a key for) and DeepSeek on OpenCode Go both run it. MOGA's operations reach the model as functions from a
// tool source: the MCP server on the desktop, the registry itself in the web version.
import type { ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
import { fromCompletion } from '../ops/usage.ts';
import { LOAD, RUN, toolset } from './toolset.ts';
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
/** Operations that change a composition: a turn that ran one is linted at its end. */
const EDITS = /^(set_|patch_|put_composition|add_|new_composition|move_|stagger_|nest_|use_template|restore|undo|redo|remove)/;
/** How many times a turn's end lint sends errors back before the turn ends anyway. */
const LINT_ROUNDS = 2;
type Issue = { rule: string; severity: string; layer?: string; scene?: string; message?: string; fix?: string };
/** The layers a call names (one, or a batch's), or null when it may touch any. */
function layersOf(input: unknown): string[] | null {
  const i = rec(input);
  if (typeof i.layer === 'string') return [i.layer];
  if (Array.isArray(i.layers)) return i.layers.map((l) => String(rec(l).layer));
  return null;
}
/** A tool answer longer than this is made one line once its turn is over. */
const KEEP = 600;
function settled(m: Msg, all: Msg[]): Msg {
  if (m.role !== 'tool' || !m.content || m.content.length <= KEEP) return m;
  const call = all
    .flatMap((x) => (x.tool_calls ?? []) as { id: string; function: { name: string; arguments?: string } }[])
    .find((c) => c.id === m.tool_call_id);
  let name = call?.function.name;
  try {
    if (name === RUN) name = String(rec(JSON.parse(call!.function.arguments || '{}')).name);
  } catch {
    // broken arguments: named as run
  }
  return { ...m, content: `(${name ?? 'tool'} answered ${m.content.length} characters, read in an earlier turn: call it again for what is current)` };
}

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
    // the operations editing needs, the rest one line each until the model loads them (toolset.ts); a conversation
    // goes on with the same functions and every message it had, byte for byte, so the provider's cache covers them
    const set = toolset(await tools.list(), i.prompt, i.transcript?.tools);
    const messages: Msg[] = [
      ...(i.transcript?.messages.length ? (i.transcript.messages as Msg[]) : [{ role: 'system' as const, content: i.system }]),
      { role: 'user', content: i.prompt },
    ];
    const start = messages.length;
    // what the next turn goes on from: this turn's long answers made one line (the agent has acted on them, and they
    // would be read again on every later turn; a read is cheaper than carrying a stale one), its edits kept whole
    const transcript = () => ({ messages: messages.map((m, k) => (k >= start ? settled(m, messages) : m)), tools: set.loaded() });
    const calls: ToolCall[] = [];
    let lintRounds = 0;
    // what the turn has changed since its last lint: composition → the layers its edits named (null: any)
    let touched = new Map<string, Set<string> | null>();
    // the lint of the latest state, started as soon as an edit lands, so it runs while the model writes its reply
    let pending: Promise<string> | undefined;
    const lintTouched = async (touched: Map<string, Set<string> | null>): Promise<string> => {
      const out: string[] = [];
      for (const [composition, layers] of touched) {
        const r = await tools.call('lint', { composition, render: true }).catch(() => undefined);
        let issues: Issue[] = [];
        try {
          issues = (JSON.parse(r?.text ?? '{}').issues ?? []) as Issue[];
        } catch {
          continue;
        }
        const errors = issues.filter((x) => x.severity === 'error' && (!layers || !x.layer || layers.has(x.layer)));
        if (!errors.length) continue;
        out.push(
          `<lint composition="${composition}" errors="${errors.length}">`,
          ...errors
            .slice(0, 8)
            .map((x) => `- ${x.rule}${x.layer ? ` on ${x.scene ? x.scene + '/' : ''}${x.layer}` : ''}: ${x.message ?? ''}${x.fix ? ` (${x.fix})` : ''}`),
          '</lint>',
        );
      }
      return out.length ? `${out.join('\n')}\nLint of what you changed found these errors. Fix them, then reply again.` : '';
    };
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
      if (!msg.tool_calls?.length) {
        // the turn is done: lint what it changed once, rendered (overflow, overlap, safe area), and send back the
        // errors on what it touched, so a change made over several steps is judged whole
        const found = lintRounds < LINT_ROUNDS && pending ? await pending : '';
        pending = undefined;
        if (!found) return { text, tools: calls, model: api.model, transcript: transcript() };
        lintRounds++;
        touched = new Map();
        messages.push({ role: 'user', content: found });
        continue;
      }
      let edited = false;
      for (const tc of msg.tool_calls) {
        let input: unknown = {};
        try {
          input = JSON.parse(tc.function.arguments || '{}');
        } catch {
          // the model sent broken arguments: the tool reports it
        }
        let name = String(tc.function.name);
        if (name === LOAD) {
          const names = Array.isArray(rec(input).names) ? (rec(input).names as unknown[]).map(String) : [];
          messages.push({ role: 'tool', tool_call_id: tc.id, content: set.load(names) || '(no names)' });
          continue;
        }
        // an operation that is not one of the functions: run names it (a model that calls it directly gets it run too)
        const viaRun = name === RUN;
        if (viaRun) {
          name = String(rec(input).name ?? '');
          input = rec(input).input ?? {};
        }
        const r = set.has(name)
          ? await tools.call(name, input).catch((e: Error) => ({ ok: false, text: e.message }))
          : { ok: false, text: `no operation "${name}": ${LOAD} lists them` };
        // a call through run with the wrong input learns the input from its answer, instead of a load_tools step
        if (viaRun && !r.ok && set.has(name)) r.text += `\n\n${set.load([name])}`;
        const call = { name, input, ok: r.ok };
        calls.push(call);
        if (r.ok && EDITS.test(name) && typeof rec(input).composition === 'string') {
          const c = String(rec(input).composition);
          const ls = layersOf(input);
          const had = touched.get(c);
          touched.set(c, had === null || ls === null ? null : new Set([...(had ?? []), ...ls]));
          edited = true;
        }
        on({ kind: 'tool', call });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: compactResult(name, r.text) || '(no output)' });
      }
      if (edited) pending = lintTouched(new Map(touched));
    }
    return { text: text || `(stopped after ${STEPS} tool steps)`, tools: calls, model: api.model, transcript: transcript() };
  } finally {
    tools.close();
  }
}
