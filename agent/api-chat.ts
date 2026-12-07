// One conversation turn on an OpenAI-compatible chat completions API (DP8): the `api` engine (a provider the person
// brought a key for) and DeepSeek on OpenCode Go both run it. MOGA's operations reach the model as functions from a
// tool source: the MCP server on the desktop, the registry itself in the web version.
import type { Image, ToolCall, Tools, TurnEvent, TurnInput, TurnResult } from './turn.ts';
import { fromCompletion } from '../ops/usage.ts';
import { LOAD, REPLY, RUN, toolset } from './toolset.ts';
import { citeMade, compactResult } from './results.ts';
import { HANDOUTS } from './orchestrate.ts';
import { EDITS, LINT_ROUNDS, lintReport, touch, type Touched } from './endlint.ts';
import { clearLimit, LimitError, noteLimit, readLimit } from './limits.ts';
import { announced, GO_ON, goOn } from './unfinished.ts';
import { log } from '../core/log.ts';

export type { Image, Tool, Tools } from './turn.ts';
/** `provider` names the service in the usage ledger (a ProviderId). */
export type Api = { url: string; key: string; model: string; provider: string; headers?: Record<string, string> };

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
type Msg = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | Part[] | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
  reasoning_content?: string;
};
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});
// Requests one turn makes at most. A film made and exported in one message took DeepSeek 31 to 60 (a 30 s motion
// graphics film ran out at 48 before it was built); the bound is for a loop that is stuck, not a long job.
export const STEPS = 120;
/** A tool answer longer than this is made one line once its turn is over. */
const KEEP = 600;
function settled(m: Msg, all: Msg[]): Msg {
  // a picture is read once, in its turn: later turns know what it showed from what the agent did and said
  if (Array.isArray(m.content))
    return {
      ...m,
      content: `(${m.content.filter((p) => p.type === 'image_url').length} image from look, seen in an earlier turn: look again for what is current)`,
    };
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
// each time, before the turn gives up: a long turn makes dozens of requests, and one refused should not end it. A quota
// used up, or a wait longer than a minute, is not waited out: the turn ends at once and says so (limits.ts). A request
// whose answer has not arrived whole within `wait` (a connection that went quiet) is asked again too, instead of
// holding the turn for ever, and so is one whose connection dropped (a Studio run on DeepSeek ended on "fetch failed"
// after its second request).
export const RETRY = { tries: 8, ms: 2000, wait: Number(process.env.MOGA_REQUEST_MS ?? 240_000) };
const WAIT_MAX = 60_000;
async function post(send: (signal: AbortSignal) => Promise<Response>, signal?: AbortSignal): Promise<{ res: Response; body: unknown }> {
  for (let n = 1; ; n++) {
    // a timer that keeps the process alive while it waits (AbortSignal.timeout's does not)
    const gone = new AbortController();
    const timer = setTimeout(() => gone.abort(new Error(`no answer within ${RETRY.wait / 1000} s`)), RETRY.wait);
    const quiet = gone.signal;
    const both = signal ? AbortSignal.any([signal, quiet]) : quiet;
    let res: Response;
    let body: unknown;
    try {
      res = await send(both);
      body = await res.json().catch((e: Error) => (quiet.aborted ? Promise.reject(e) : {}));
    } catch (e) {
      // a connection that went quiet or dropped ("fetch failed") is asked again; a stopped turn is not
      const dropped = (e as Error).message === 'fetch failed' && (e as { cause?: { code?: string } }).cause?.code !== 'ENOTFOUND';
      if (signal?.aborted || n >= RETRY.tries || !(quiet.aborted || dropped)) throw e;
      if (!quiet.aborted) await new Promise((r) => setTimeout(r, Math.min(WAIT_MAX, RETRY.ms * 2 ** (n - 1))));
      continue;
    } finally {
      clearTimeout(timer);
    }
    if ((res.status !== 429 && res.status < 500) || n >= RETRY.tries || signal?.aborted) return { res, body };
    const now = Date.now();
    if (res.status === 429) {
      const limit = readLimit(429, res.headers, body ?? {}, now);
      if (limit && (limit.kind === 'quota' || (limit.until && limit.until - now > WAIT_MAX))) return { res, body };
    }
    const after = Number(res.headers.get('retry-after'));
    const wait = Math.min(WAIT_MAX, Number.isFinite(after) && after > 0 ? after * 1000 : RETRY.ms * 2 ** (n - 1));
    await new Promise((r) => setTimeout(r, wait));
  }
}

// How long a turn waits at its end for the lint of what it changed. A lint still running then goes on in the background
// and its errors come with the person's next message, so a slow check never holds the reply.
const lintWait = () => Number(process.env.MOGA_LINT_WAIT_MS ?? 3000);
const deferred = new Map<string, Promise<string>>();
/** The lint, if it answers within the wait; otherwise it is kept for the conversation's next turn. */
async function lintNow(conversation: string, pending: Promise<string>): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = Symbol('late');
  const r = await Promise.race([pending, new Promise<typeof late>((ok) => (timer = setTimeout(() => ok(late), lintWait())))]);
  clearTimeout(timer);
  if (r !== late) return r;
  deferred.set(conversation, pending);
  return '';
}

export async function apiTurn(api: Api, tools: Tools, i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult> {
  try {
    // the operations editing needs, the rest one line each until the model loads them (toolset.ts); a conversation
    // goes on with the same functions and every message it had, byte for byte, so the provider's cache covers them
    const set = toolset(await tools.list(), i.prompt, i.transcript?.tools, i.mode);
    // the lint of the last turn's changes that finished after it ended: its errors come before this message
    const earlier = deferred.get(i.conversation);
    deferred.delete(i.conversation);
    const owed = earlier ? await earlier.catch(() => '') : '';
    const messages: Msg[] = [
      ...(i.transcript?.messages.length ? (i.transcript.messages as Msg[]) : [{ role: 'system' as const, content: i.system }]),
      {
        role: 'user',
        content: owed
          ? `${owed.replace(/ Fix them, then reply again\.$/, ' (from your last turn: fix them along with this request)')}\n\n${i.prompt}`
          : i.prompt,
      },
    ];
    const start = messages.length;
    // what the next turn goes on from: this turn's long answers made one line (the agent has acted on them, and they
    // would be read again on every later turn; a read is cheaper than carrying a stale one), its edits kept whole
    const transcript = () => ({ messages: messages.map((m, k) => (k >= start ? settled(m, messages) : m)), tools: set.loaded() });
    const calls: ToolCall[] = [];
    let lintRounds = 0;
    // times the turn was sent on after a reply that announced a step and called nothing (unfinished.ts)
    let goneOn = 0;
    // what the turn has changed since its last lint
    let touched: Touched = new Map();
    // the lint of the latest state, started as soon as an edit lands, so it runs while the model writes its reply
    let pending: Promise<string> | undefined;
    let text = '';
    // the thinking level a conversation was set to (none: the model's default); DeepSeek turns thinking off its own way
    const quick = !i.thinking
      ? {}
      : i.thinking === 'off'
        ? /deepseek/i.test(api.model)
          ? { thinking: { type: 'disabled' } }
          : {}
        : { reasoning_effort: i.thinking };
    // what the person sent since the last step goes in before the next one (steer)
    const steered = () => {
      const t = i.steer?.();
      if (t) messages.push({ role: 'user', content: t });
      return !!t;
    };
    for (let step = 0; step < STEPS; step++) {
      if (i.signal?.aborted) throw new Error('stopped');
      if (step) steered();
      const { res, body: answered } = await post(
        (signal) =>
          fetch(`${api.url}/chat/completions`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${api.key}`,
              'x-opencode-session': `moga-chat-${i.conversation}`,
              ...api.headers,
            },
            body: JSON.stringify({ model: api.model, messages, tools: set.functions(), tool_choice: 'auto', ...quick }),
            signal,
          }),
        i.signal,
      );
      const body = rec(answered);
      if (!res.ok) {
        // a rate limit or a used-up quota: said as one, and the model marked in the picker until it can answer
        const limit = readLimit(res.status, res.headers, body);
        if (limit) {
          const l = { ...limit, provider: api.provider, model: api.model };
          noteLimit(l);
          throw new LimitError(l);
        }
      }
      if (res.ok) clearLimit(api.provider, api.model);
      if (!res.ok) throw new Error(`${api.model} answered ${res.status}: ${rec(body.error).message ?? JSON.stringify(body).slice(0, 300)}`);
      const used = fromCompletion(api.provider, String(body.model || api.model), body.usage);
      if (used) on({ kind: 'usage', usage: used, billing: used.billing ?? 'key' });
      const choice = rec(body.choices?.[0]);
      const msg = rec(choice.message);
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
        // a reply cut off, or one that ends on the step it is about to take ("现在渲染成片到 out/final.mp4。") with no
        // call for it: the turn goes on, so the step is taken instead of only said
        const cut = choice.finish_reason === 'length';
        if (goneOn < GO_ON && (cut || announced(msg.content))) {
          goneOn++;
          log('info', 'agent.go_on', { chat: i.conversation, data: { cut, said: String(msg.content ?? '').slice(-160) } });
          messages.push({ role: 'user', content: goOn(cut) });
          continue;
        }
        // the turn is done: lint what it changed once, rendered (overflow, overlap, safe area), and send back the
        // errors on what it touched, so a change made over several steps is judged whole
        const found = lintRounds < LINT_ROUNDS && pending ? await lintNow(i.conversation, pending) : '';
        pending = undefined;
        if (!found) {
          // a message sent as the reply was written: the turn answers it too
          if (steered()) continue;
          return { text, tools: calls, model: api.model, transcript: transcript() };
        }
        lintRounds++;
        touched = new Map();
        messages.push({ role: 'user', content: found });
        continue;
      }
      let edited = false;
      // a step that edits and already says its reply ends the turn once its edits land and lint finds nothing: one
      // request instead of two, the second only to say what the first did
      const replied: string[] = [];
      let final = true;
      // pictures the step's tools answered with: shown to the model after every answer of the step (an API takes
      // images only in a user message, and a tool answer must follow its call)
      const seen: Image[] = [];
      for (const tc of msg.tool_calls) {
        let input: unknown = {};
        try {
          input = JSON.parse(tc.function.arguments || '{}');
        } catch {
          // the model sent broken arguments: the tool reports it
        }
        // the reply said with the call: not part of the operation's input
        const said = rec(input)[REPLY];
        if (rec(input)[REPLY] !== undefined) delete rec(input)[REPLY];
        let name = String(tc.function.name);
        if (name === LOAD) {
          final = false;
          const names = Array.isArray(rec(input).names) ? (rec(input).names as unknown[]).map(String) : [];
          messages.push({ role: 'tool', tool_call_id: tc.id, content: set.load(names) || '(no names)' });
          if (typeof said === 'string' && said.trim()) replied.push(said.trim());
          continue;
        }
        // an operation that is not one of the functions: run names it (a model that calls it directly gets it run too)
        const viaRun = name === RUN;
        if (viaRun) {
          name = String(rec(input).name ?? '');
          input = rec(input).input ?? {};
        }
        const r: { ok: boolean; text: string; images?: Image[] } = set.has(name)
          ? await tools.call(name, set.input(name, input)).catch((e: Error) => ({ ok: false, text: e.message }))
          : { ok: false, text: `no operation "${name}": ${LOAD} lists them` };
        // a call through run with the wrong input learns the input from its answer, instead of a load_tools step
        if (viaRun && !r.ok && set.has(name)) r.text += `\n\n${set.load([name])}`;
        const call = { name, input, ok: r.ok };
        calls.push(call);
        if (!r.ok || !(EDITS.test(name) || HANDOUTS.test(name))) final = false;
        if (r.ok && touch(touched, name, input)) edited = true;
        on({ kind: 'tool', call });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: compactResult(name, r.text) || '(no output)' });
        // said before the call made its version: the version it cites as "this" is the one it answered with
        if (typeof said === 'string' && said.trim()) replied.push(citeMade(said.trim(), r.ok ? r.text : ''));
        if (r.images?.length) seen.push(...r.images);
      }
      if (seen.length) final = false;
      // a reply that announces the next step does not end the turn, whatever the step's calls were
      if (final && announced(replied.length ? replied.join('\n\n') : msg.content)) final = false;
      // only a step that said its reply (in its text, or with a call) ends the turn
      if (replied.length) {
        const say = replied.join('\n\n');
        text += (text ? '\n\n' : '') + say;
        on({ kind: 'text', text: say });
      } else if (!String(msg.content ?? '').trim()) final = false;
      if (seen.length)
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text: `What ${seen.length > 1 ? 'those calls' : 'that call'} showed:` },
            ...seen.map((im) => ({ type: 'image_url' as const, image_url: { url: `data:${im.mimeType};base64,${im.data}` } })),
          ],
        });
      if (edited) pending = lintReport((n, x) => tools.call(n, x), new Map(touched));
      if (final) {
        const found = lintRounds < LINT_ROUNDS && pending ? await lintNow(i.conversation, pending) : '';
        pending = undefined;
        if (!found) {
          // the conversation goes on as if the model had said its reply after the answers: a turn that ends on a
          // tool answer is not one a model was trained to go on from
          if (replied.length) messages.push({ role: 'assistant', content: replied.join('\n\n') });
          if (steered()) continue;
          return { text, tools: calls, model: api.model, transcript: transcript() };
        }
        lintRounds++;
        touched = new Map();
        messages.push({ role: 'user', content: found });
      }
    }
    // said as the reply's end, so what the model last said is not read as the turn's result
    const stopped = `(stopped after ${STEPS} steps before finishing: send another message to go on)`;
    on({ kind: 'text', text: stopped });
    return { text: text ? `${text}\n\n${stopped}` : stopped, tools: calls, model: api.model, transcript: transcript() };
  } finally {
    // a lint left for the next turn still needs the tools it runs on: they close once it is done
    const owed = deferred.get(i.conversation);
    const close = () => tools.close();
    if (owed) void owed.then(close, close);
    else close();
  }
}
