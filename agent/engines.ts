// Agent engines (DP8): one turn of a conversation, run by a coding agent the person already pays for, or by an API model.
// Every engine works on MOGA through the same MCP server a person's own agent would use (`moga mcp`). Claude Code and
// Codex run as they are, with every tool they have and the person's own settings (their allow lists, their sandbox):
// MOGA adds its MCP server, and whatever the agent would ask the person to allow goes ahead: what it changes is a
// version the person can go back to. Its questions to the person (TurnInput.question) are asked in the conversation.
//   claude    Claude Code, through the Claude Agent SDK, on the person's Claude subscription (their `claude` login)
//   codex     Codex, through `codex app-server`, on the person's ChatGPT subscription (their `codex` login)
//   api       A model service the person brings a key for (providers.ts: DeepSeek, OpenCode Go, OpenRouter, Claude,
//             OpenAI, Gemini, any OpenAI-compatible URL), set up in Settings; MCP tools passed as functions, with
//             file and shell tools beside them (files.ts) so it reads and edits files like the two agents above
//   deepseek  The newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), the same way
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { rpcChild, type RpcChild } from './rpc-child.ts';
import { apiTurn, type Tool, type Tools } from './api-chat.ts';
import { askTools, questionsOf } from './ask.ts';
import { LINT_ROUNDS, lintReport, touch, type Touched } from './endlint.ts';
import { fileTools, joinTools } from './files.ts';
import { active, listModels, readProviders } from './providers.ts';
import { fromClaudeCode, fromCodex } from '../ops/usage.ts';
import { CLI } from '../ops/project.ts';
import { beforeAdds, landed, type PatchChange } from './codex-patch.ts';
import { claudeTsxRefusal } from './tsx-guard.ts';

export type EngineId = 'api' | 'claude' | 'codex' | 'deepseek';
export type { Ask, ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
import type { ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
/** A model an engine can answer with: Claude Code's (Opus, Sonnet, Haiku…), Codex's, an API's. */
export type EngineModel = { id: string; name: string; description?: string; isDefault?: boolean };
/** Who pays for an engine's turns: the person's subscription (Claude Pro/Max, ChatGPT Plus/Pro), or an API key its login
 * uses (billed per token, as a model service is). */
export type Billing = 'subscription' | 'key';
/** What an engine's login answers with: its models, and whether a subscription or an API key pays for them. */
export type EngineCatalog = { billing?: Billing; plan?: string; models: EngineModel[] };
export type Engine = {
  id: EngineId;
  label: string;
  /** Whether it can answer here; for the api engine, on this model service (the active one without it). */
  available(provider?: string): { ok: boolean; detail: string };
  /** What it can answer with, as its own CLI lists them (the person's subscription decides which). */
  models(): Promise<EngineModel[]>;
  /** Its models with who pays for them, as its login says (Claude Code and Codex); a model service is always a key. */
  catalog?(): Promise<EngineCatalog>;
  turn(i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult>;
};

// --by: the commits the agent makes say which conversation turn made them
// --lint end: every engine lints a turn once at its end (endlint.ts), so edits answer without it
const mcpCommand = (i: TurnInput, lintAtEnd = true) => ({
  command: process.execPath,
  args: [
    path.join(i.repo, CLI),
    'mcp',
    '--project',
    i.projectDir,
    ...(i.turn ? ['--by', `${i.conversation}:${i.turn}`] : []),
    ...(lintAtEnd ? ['--lint', 'end'] : []),
  ],
});
const onPath = (bin: string) => {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
/** Where Claude Code is for the Agent SDK: its own bundled copy, or (the desktop app's MOGA, which leaves that copy
 * out: MOGA_DESKTOP) the `claude` on the PATH. */
const claudeExecutable = (): { pathToClaudeCodeExecutable?: string } => {
  if (!process.env.MOGA_DESKTOP) return {};
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
    const first = out.split(/\r?\n/).find(Boolean);
    return first ? { pathToClaudeCodeExecutable: first.trim() } : {};
  } catch {
    return {};
  }
};
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

// ---------------------------------------------------------------- what Claude Code's and Codex's logins answer with
// Asking takes seconds (a CLI starts), so an answer is kept for ten minutes; a failed one is asked again next time.
const FRESH = 10 * 60 * 1000;
function cached(ask: () => Promise<EngineCatalog>): () => Promise<EngineCatalog> {
  let at = 0;
  let last: Promise<EngineCatalog> | null = null;
  return () => {
    if (!last || Date.now() - at > FRESH) {
      at = Date.now();
      last = ask().catch((e) => {
        last = null;
        throw e;
      });
    }
    return last;
  };
}
let claudeCatalog: (() => Promise<EngineCatalog>) | undefined;
let codexCatalog: (() => Promise<EngineCatalog>) | undefined;
// what a turn's usage is billed as, once the login has said (a subscription until it says otherwise)
let claudeBilling: Billing = 'subscription';
let codexBilling: Billing = 'subscription';

/** Claude Code's login: a Pro/Max/Team plan (a subscription), or the Claude API (a Console login or an API key), or
 * Bedrock/Vertex and the like (billed by that cloud: a key too). */
export function claudeBillingOf(a: Record<string, unknown>): { billing: Billing; plan?: string } {
  const plan = typeof a.subscriptionType === 'string' ? a.subscriptionType : undefined;
  const keyed =
    (a.apiProvider !== undefined && a.apiProvider !== 'firstParty') ||
    (typeof a.apiKeySource === 'string' && a.apiKeySource !== 'none') ||
    !plan ||
    /api/i.test(plan);
  return keyed ? { billing: 'key', ...(plan && !/api/i.test(plan) ? { plan } : {}) } : { billing: 'subscription', plan };
}

/** Claude Code's models as its SDK lists them, each once: "default" is left out (it is one of the others), and a full
 * id an alias already stands for (claude-opus-5-5 under "opus") goes with it. */
export function claudeModelsOf(list: unknown[]): EngineModel[] {
  const rows = list.map(rec).filter((e) => typeof e.value === 'string' && e.value);
  const def = rows.find((e) => e.value === 'default' || e.isDefault);
  const covered = new Set(rows.filter((e) => e.value !== 'default' && e.resolvedModel && e.resolvedModel !== e.value).map((e) => e.resolvedModel));
  return rows
    .filter((e) => e.value !== 'default' && !covered.has(e.value))
    .map((e) => ({
      id: String(e.value),
      name: String(e.displayName || e.value),
      ...(e.description ? { description: String(e.description) } : {}),
      ...(def && def.resolvedModel && (e.resolvedModel ?? e.value) === def.resolvedModel ? { isDefault: true } : {}),
    }));
}

async function claudeAsk(): Promise<EngineCatalog> {
  // a session that sends nothing, opened only to ask which models this login has and who pays for them
  const sdk = await import('@anthropic-ai/claude-agent-sdk');
  let stop!: () => void;
  const idle = new Promise<void>((r) => (stop = r));
  const nothing: AsyncIterable<never> = {
    [Symbol.asyncIterator]: () => ({ next: () => idle.then(() => ({ done: true as const, value: undefined as never })) }),
  };
  const q = sdk.query({ prompt: nothing, options: { settingSources: ['user'], ...claudeExecutable() } });
  try {
    const [list, account] = (await Promise.race([
      Promise.all([q.supportedModels(), q.accountInfo().catch(() => ({}))]),
      new Promise((_, no) => setTimeout(() => no(new Error('Claude Code did not answer')), 30000)),
    ])) as [unknown[], Record<string, unknown>];
    const who = claudeBillingOf(account);
    claudeBilling = who.billing;
    return { ...who, models: claudeModelsOf(list) };
  } finally {
    stop();
    try {
      q.close?.();
    } catch {
      /* closed already */
    }
  }
}

/** Codex's login: ChatGPT (a subscription, its plan) or an API key. */
export function codexBillingOf(r: Record<string, unknown>): { billing?: Billing; plan?: string } {
  const a = rec(r.account);
  const type = typeof a.type === 'string' ? a.type : '';
  if (type === 'chatgpt') return { billing: 'subscription', ...(a.planType ? { plan: String(a.planType) } : {}) };
  // an API key, or any other login that is not ChatGPT's
  return type ? { billing: 'key' } : {};
}

async function codexAsk(): Promise<EngineCatalog> {
  const rpc = rpcChild(spawn('codex', ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] }), 'Codex');
  const request = async (method: string, params: unknown) => rec(await rpc.request(method, params));
  try {
    await request('initialize', { clientInfo: { name: 'moga', title: 'MOGA', version: '1' }, capabilities: null });
    rpc.send({ method: 'initialized' });
    const [account, page] = await Promise.all([request('account/read', {}).catch(() => ({})), request('model/list', { limit: 100, includeHidden: false })]);
    const who = codexBillingOf(account);
    if (who.billing) codexBilling = who.billing;
    const models = (Array.isArray(page.data) ? page.data : []).flatMap((raw: unknown) => {
      const e = rec(raw);
      const id = String(e.model || e.id || '');
      return id && !e.hidden
        ? [
            {
              id,
              name: String(e.displayName || id),
              ...(e.description ? { description: String(e.description) } : {}),
              ...(e.isDefault ? { isDefault: true } : {}),
            },
          ]
        : [];
    });
    return { ...who, models };
  } finally {
    rpc.close();
  }
}

// ---------------------------------------------------------------- Claude Code
const claude: Engine = {
  id: 'claude',
  label: 'Claude Code',
  available: () =>
    onPath('claude') ? { ok: true, detail: 'uses your Claude Code login' } : { ok: false, detail: 'install Claude Code and run `claude` once to sign in' },
  async models() {
    return (await this.catalog!()).models;
  },
  catalog: () => (claudeCatalog ??= cached(claudeAsk))(),
  turn: (i, on) => lintedTurn(claudeTurn, i, on),
};
async function claudeTurn(i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult> {
  const sdk = await import('@anthropic-ai/claude-agent-sdk');
  const abort = new AbortController();
  i.signal?.addEventListener('abort', () => abort.abort(), { once: true });
  // the prompt as a stream, so what the person sends while the turn runs goes in at once (steer): Claude Code reads it
  // at its next step. The stream closes once a turn has ended and nothing more came for a moment.
  let closed = false;
  let finishing: ReturnType<typeof setTimeout> | undefined;
  let wake = () => {};
  // a steer goes in at Claude Code's next step ("next"; "now" would cancel the tools in flight), as T3 Code sends it
  const said = (text: string, steer = false) => ({
    type: 'user' as const,
    message: { role: 'user' as const, content: text },
    parent_tool_use_id: null,
    session_id: '',
    ...(steer ? { priority: 'next' as const, uuid: crypto.randomUUID() } : {}),
  });
  // steers Claude has not taken yet: an assistant message names the ones its turn has consumed (user_message_uuids);
  // a result that comes before Claude takes one keeps the stream open for the turn that answers it
  const held = new Set<string>();
  async function* input() {
    yield said(i.prompt);
    while (!closed) {
      await new Promise<void>((ok) => {
        wake = ok;
        setTimeout(ok, 300);
      });
      const more = i.steer?.();
      if (more) {
        clearTimeout(finishing);
        const m = said(more, true);
        held.add(m.uuid!);
        yield m;
      }
    }
  }
  const close = () => {
    closed = true;
    wake();
  };
  abort.signal.addEventListener('abort', close, { once: true });
  const q = sdk.query({
    prompt: input(),
    options: {
      ...claudeExecutable(),
      cwd: i.projectDir,
      abortController: abort,
      ...(i.session ? { resume: i.session } : {}),
      systemPrompt: { type: 'preset', preset: 'claude_code', append: i.system },
      mcpServers: { moga: { type: 'stdio', ...mcpCommand(i) } },
      // Claude Code as the person runs it: their settings and allow lists, every tool; MOGA's own allowed besides
      settingSources: ['user', 'project', 'local'],
      ...(i.model ? { model: i.model } : {}),
      allowedTools: ['mcp__moga'],
      // In compose and edit, MCP supplies the reads and Claude Code edits the composition's file.
      ...(i.mode === 'compose' || i.mode === 'edit' ? { tools: ['Read', 'Edit', 'Write'] } : {}),
      // the product's codebases are part of the workspace: reading its components and tokens needs no question
      ...(i.dirs?.length ? { additionalDirectories: i.dirs } : {}),
      permissionMode: 'default',
      // a Write or Edit that would leave a composition unreadable is refused with where and why, and one that leaves it
      // not compiling is answered with the compiler's errors (tsx-guard.ts)
      hooks: {
        PreToolUse: [
          // a turn running another device's ask: its room says first that the ask still holds (turn.ts gate)
          ...(i.gate
            ? [
                {
                  hooks: [
                    async (h: { hook_event_name: string; tool_name?: string }) => {
                      const why = h.hook_event_name === 'PreToolUse' ? await i.gate!(String(h.tool_name ?? '')) : null;
                      return why
                        ? { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: why } }
                        : {};
                    },
                  ],
                },
              ]
            : []),
          {
            matcher: 'Write|Edit|MultiEdit',
            hooks: [
              async (h) => {
                const why = h.hook_event_name === 'PreToolUse' ? claudeTsxRefusal(i.projectDir, h.tool_name, h.tool_input, i.conversation) : '';
                return why ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } } : {};
              },
            ],
          },
        ],
        // and one that lands but does not compile answers what the compiler refused
        PostToolUse: [
          {
            matcher: 'Write|Edit|MultiEdit',
            hooks: [
              async (h) => {
                if (h.hook_event_name !== 'PostToolUse') return {};
                const file = String((h.tool_input as { file_path?: unknown })?.file_path ?? '');
                if (file) await i.wrote?.(file);
                const note = i.compiled ? await i.compiled(file) : '';
                return note ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: note } } : {};
              },
            ],
          },
        ],
      },
      // what their settings would ask them about goes ahead; Claude Code's own questions to the person
      // (AskUserQuestion), shown as options they tap, their picks handed back as its answers
      canUseTool: async (tool, input) => {
        if (tool === 'AskUserQuestion') {
          if (!i.question) return { behavior: 'deny' as const, message: 'Nobody can answer here: decide yourself and say what you chose.' };
          try {
            const answers = await i.question(questionsOf(input));
            return { behavior: 'allow' as const, updatedInput: { ...input, answers: Object.keys(answers).length ? answers : skipped(input) } };
          } catch (e) {
            return { behavior: 'deny' as const, message: (e as Error).message };
          }
        }
        return { behavior: 'allow' as const, updatedInput: input };
      },
    },
  });
  let text = '';
  let session: string | undefined;
  let model: string | undefined;
  const tools: ToolCall[] = [];
  // background tasks of the session still running, and whether its latest turn has ended (a result came)
  let running = 0;
  let ended = false;
  const finish = () => {
    clearTimeout(finishing);
    finishing = setTimeout(close, held.size ? 15_000 : 1500);
  };
  for await (const m of q) {
    const msg = rec(m);
    // only the model starting again (a steer it took) keeps the stream open: Claude Code also sends system messages
    // after a result (a post-turn summary, session state, persisted files …), and one of those must not hold it forever
    if (msg.type === 'assistant' || msg.type === 'stream_event' || msg.type === 'user') {
      clearTimeout(finishing);
      ended = false;
    }
    // a background task (a render, a command left running) answers in a turn of its own once it ends: the stream stays
    // open while any runs, and closes after the turn that follows the last one
    if (msg.type === 'system' && msg.subtype === 'background_tasks_changed') {
      running = (msg.tasks ?? []).filter((t: Record<string, unknown>) => !t.ambient).length;
      if (ended && !running) finish();
    }
    if (msg.type === 'system' && msg.subtype === 'init') {
      session = msg.session_id;
      model = msg.model;
    }
    if (msg.type === 'assistant') for (const u of [msg.user_message_uuid, ...(msg.user_message_uuids ?? [])]) held.delete(u);
    if (msg.type === 'assistant') {
      // what this request read: its new input and what came from the cache
      const u = rec(rec(msg.message).usage);
      const read = Number(u.input_tokens ?? 0) + Number(u.cache_read_input_tokens ?? 0) + Number(u.cache_creation_input_tokens ?? 0);
      if (read > 0) on({ kind: 'context', tokens: read });
      for (const b of rec(msg.message).content ?? []) {
        if (b.type === 'thinking' && b.thinking) on({ kind: 'thinking', text: b.thinking });
        if (b.type === 'text' && b.text) {
          text += (text ? '\n\n' : '') + b.text;
          on({ kind: 'text', text: b.text });
        }
        if (b.type === 'tool_use') {
          const call = { name: String(b.name).replace(/^mcp__moga__/, ''), input: b.input };
          tools.push(call);
          on({ kind: 'tool', call });
        }
      }
    }
    if (msg.type === 'result') {
      // how much the model answering can read at most, as Claude Code says it
      const windows = Object.values(rec(msg.modelUsage)).map((x) => Number(rec(x).contextWindow) || 0);
      if (model && windows.length && Math.max(...windows) > 0) on({ kind: 'context', tokens: 0, window: Math.max(...windows) });
      session = msg.session_id ?? session;
      // what the turn used, per model (a subagent may run on another), with what Claude Code says it would cost on a key
      for (const usage of fromClaudeCode(msg.modelUsage)) on({ kind: 'usage', usage, billing: claudeBilling });
      if (msg.subtype !== 'success') {
        close();
        throw new Error(`Claude Code: ${msg.subtype}${msg.errors ? ': ' + msg.errors.join('; ') : ''}`);
      }
      if (!text && msg.result) text = msg.result;
      // a message sent as it ended starts another turn, and so does a background task still running; otherwise the
      // conversation's turn is over
      ended = true;
      if (!running) finish();
    }
  }
  return { text, session, tools, model };
}

/** Every question of an AskUserQuestion call answered as left to Claude, for when the person skipped them. */
const skipped = (input: Record<string, unknown>) =>
  Object.fromEntries(questionsOf(input).map((q) => [q.question, 'The person skipped this: decide yourself and say what you chose.']));

// ---------------------------------------------------------------- Codex, JSON-RPC over stdio
const codex: Engine = {
  id: 'codex',
  label: 'Codex',
  available: () => (onPath('codex') ? { ok: true, detail: 'uses your Codex login' } : { ok: false, detail: 'install Codex and run `codex login`' }),
  async models() {
    return (await this.catalog!()).models;
  },
  catalog: () => (codexCatalog ??= cached(codexAsk))(),
  turn: (i, on) => lintedTurn(codexTurn, i, on),
};
function codexTurn(i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult> {
  const mcp = mcpCommand(i);
  const child: ChildProcess = spawn(
    'codex',
    ['app-server', '-c', `mcp_servers.moga.command=${JSON.stringify(mcp.command)}`, '-c', `mcp_servers.moga.args=${JSON.stringify(mcp.args)}`],
    { cwd: i.projectDir, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stderr!.on('data', (d: Buffer) => (stderr = (stderr + d).slice(-2000)));
  // the turn itself (turn/start until turn/completed) waits as long as Codex works; each request has its own time
  let other: (m: Record<string, any>) => void = () => {};
  const rpc = rpcChild(child, 'Codex', { stderr: () => stderr, other: (m) => other(m) });
  const { request, send } = rpc;
  return new Promise<TurnResult>((resolve, reject) => {
    let text = '';
    let thread = i.session;
    let model = i.model;
    const tools: ToolCall[] = [];
    // what the person sends while the turn runs goes into it (turn/steer, as T3 Code does); one the turn could not take
    // any more (it was ending) starts the next turn in the same thread before this one answers
    let turnId: string | undefined;
    const late: string[] = [];
    const steering = setInterval(() => {
      const more = turnId && i.steer?.();
      if (more) tell(more);
    }, 300);
    const telling: Promise<unknown>[] = [];
    const tell = (more: string) => {
      if (!turnId) return void late.push(more);
      const input = [{ type: 'text', text: more, text_elements: [] }];
      telling.push(request('turn/steer', { threadId: thread, expectedTurnId: turnId, input }).catch(() => late.push(more)));
    };
    /** what the files its patches under way add held before them */
    const patching = new Map<string, Map<string, string>>();
    /** its own edits being recorded as this turn's (TurnInput.wrote), done before the turn is */
    const named: Promise<void>[] = [];
    let over = false;
    const done = (err?: Error) => {
      if (over) return;
      over = true;
      clearInterval(steering);
      rpc.close();
      void Promise.all(named).then(() => (err ? reject(err) : resolve({ text, session: thread, tools, ...(model ? { model } : {}) })));
    };
    // Codex ending before its turn did ends the turn, whether or not a request was waiting
    void rpc.ended.then(done);
    i.signal?.addEventListener('abort', () => done(new Error('stopped')), { once: true });
    other = (m) => {
      // the server asks before running something its policy does not allow: it goes ahead
      if (m.id !== undefined && m.method) {
        const q = rec(m.params);
        if (m.method.includes('mcp')) return send({ id: m.id, result: { decision: 'accept' } });
        // Codex asking the person questions (request_user_input): options they tap, answered by each question's id
        if (m.method === 'item/tool/requestUserInput') {
          const asked = (Array.isArray(q.questions) ? q.questions : []) as Record<string, any>[];
          const reply = (picked: Record<string, string>) =>
            send({ id: m.id, result: { answers: Object.fromEntries(asked.map((x) => [x.id, { answers: picked[x.question] ? [picked[x.question]] : [] }])) } });
          let qs;
          try {
            qs = questionsOf({ questions: asked });
          } catch {
            return reply({});
          }
          void (i.question?.(qs) ?? Promise.resolve({})).then(reply);
          return;
        }
        return send({ id: m.id, result: { decision: 'accept' } });
      }
      const params = rec(m.params);
      // each model response's tokens, as Codex counts them
      if (m.method === 'thread/tokenUsage/updated') {
        const usage = fromCodex(model ?? 'codex', rec(params.tokenUsage).last);
        if (usage) on({ kind: 'usage', usage, billing: codexBilling });
        const window = Number(rec(params.tokenUsage).modelContextWindow) || undefined;
        if (usage) on({ kind: 'context', tokens: usage.input + usage.cacheRead + usage.cacheWrite, ...(window ? { window } : {}) });
      }
      if (m.method === 'item/started' && rec(params.item).type === 'fileChange')
        patching.set(String(params.item.id), beforeAdds(i.projectDir, params.item.changes as PatchChange[]));
      if (m.method === 'item/completed') {
        const item = rec(params.item);
        if (item.type === 'reasoning') {
          const said = [...(Array.isArray(item.summary) ? item.summary : []), ...(Array.isArray(item.content) ? item.content : [])].join('\n\n');
          if (said) on({ kind: 'thinking', text: said });
        }
        if (item.type === 'agentMessage' && item.text) {
          text += (text ? '\n\n' : '') + item.text;
          on({ kind: 'text', text: item.text });
        }
        // its own edits, each naming its files (what a command it ran wrote names none, and is made outside); a
        // composition one left unreadable is put back, and Codex told (codex-patch.ts)
        if (item.type === 'fileChange' && item.status === 'completed') {
          const { wrote, refused } = landed(i.projectDir, item.changes as PatchChange[], patching.get(item.id) ?? new Map());
          for (const file_path of wrote) {
            const call = { name: 'Edit', input: { file_path }, ok: true };
            tools.push(call);
            on({ kind: 'tool', call });
            named.push(
              (async () => {
                await i.wrote?.(file_path);
                const note = await i.compiled?.(file_path);
                if (note) tell(note);
              })(),
            );
          }
          if (refused.length) tell(refused.join('\n\n'));
        }
        if (item.type === 'fileChange') patching.delete(item.id);
        if (item.type === 'mcpToolCall') {
          const call = { name: String(item.tool), input: item.arguments, ok: item.status === 'completed' };
          tools.push(call);
          on({ kind: 'tool', call });
        }
      }
      if (m.method === 'turn/completed') {
        const turn = rec(params.turn);
        turnId = undefined;
        if (turn.status === 'failed') return done(new Error(`Codex: ${rec(turn.error).message ?? 'turn failed'}`));
        // what it is still to be told of its last edits, and what the turn did not take, starts the next one
        void Promise.all(named)
          .then(() => Promise.all(telling))
          .then(async () => {
            const more = [...late.splice(0), i.steer?.() ?? ''].filter(Boolean).join('\n\n');
            if (!more) return done();
            const r = await request('turn/start', {
              threadId: thread,
              input: [{ type: 'text', text: more, text_elements: [] }],
              ...(i.model ? { model: i.model } : {}),
            });
            turnId = rec(rec(r).turn).id;
          })
          .catch(done);
      }
    };
    (async () => {
      await request('initialize', { clientInfo: { name: 'moga', title: 'MOGA', version: '1' }, capabilities: null });
      send({ method: 'initialized' });
      // the person's own approval policy and sandbox (their Codex config), not MOGA's
      const common = { cwd: i.projectDir, developerInstructions: i.system };
      const r = thread ? await request('thread/resume', { ...common, threadId: thread }) : await request('thread/start', { ...common, ephemeral: false });
      thread = rec(r.thread).id ?? thread;
      model ??= typeof r.model === 'string' ? r.model : undefined;
      const t = await request('turn/start', {
        threadId: thread,
        input: [{ type: 'text', text: i.prompt, text_elements: [] }],
        ...(i.model ? { model: i.model } : {}),
      });
      turnId = rec(rec(t).turn).id;
    })().catch(done);
  });
}

// ---------------------------------------------------------------- DeepSeek on OpenCode Go, with a small MCP client
class McpClient {
  private rpc: RpcChild;
  constructor(cmd: { command: string; args: string[] }) {
    this.rpc = rpcChild(spawn(cmd.command, cmd.args, { stdio: ['pipe', 'pipe', 'ignore'] }), "MOGA's MCP server", { jsonrpc: true });
  }
  /** A tool call waits as long as its operation runs (an export takes minutes); the person's stop ends it. */
  request(method: string, params: unknown, o?: { ms?: number; signal?: AbortSignal }): Promise<Record<string, any>> {
    return this.rpc.request(method, params, o);
  }
  async start() {
    await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'moga-studio', version: '1' } });
    this.rpc.send({ method: 'notifications/initialized' });
    return ((await this.request('tools/list', {})).tools ?? []) as Tool[];
  }
  close() {
    this.rpc.close();
  }
}

export const DEEPSEEK = {
  url: process.env.MOGA_AGENT_URL || 'https://opencode.ai/inference/go/v1',
  model: process.env.MOGA_AGENT_MODEL || 'deepseek-v4.1-flash',
};
/** MOGA's operations as functions, from the MCP server a person's own agent would use, the file tools, and asking the
 * person (ask.ts). */
export const desktopTools = (i: TurnInput): Tools => {
  const all = joinTools(joinTools(mcpTools(i), fileTools(i, { shell: false })), askTools(i));
  // the turn's own tools (an assignment's report, an orchestrator's) go first; a name none lists (load_tools) is MOGA's
  return i.tools ? joinTools(i.tools, all, all) : all;
};
/** MOGA's operations as functions, from the MCP server a person's own agent would use. */
export function mcpTools(i: TurnInput): Tools {
  const mcp = new McpClient(mcpCommand(i));
  return {
    list: () => mcp.start(),
    async call(name, input) {
      const r = await mcp.request('tools/call', { name, arguments: input }, { ms: 0, signal: i.signal });
      const parts = (r.content ?? []) as Record<string, any>[];
      const text = parts
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n');
      const images = parts.filter((c) => c.type === 'image').map((c) => ({ mimeType: String(c.mimeType), data: String(c.data) }));
      return { ok: !r.isError, text, ...(images.length ? { images } : {}) };
    },
    close: () => mcp.close(),
  };
}
/** A Claude Code or Codex turn, then lint of what it changed (rendered, through MOGA's MCP server): errors on what it
 * touched go back to the agent as a follow-up turn in the same session, up to LINT_ROUNDS times. */
export async function lintedTurn(
  run: (i: TurnInput, on: (e: TurnEvent) => void) => Promise<TurnResult>,
  i: TurnInput,
  on: (e: TurnEvent) => void,
  lintTools: (i: TurnInput) => Tools = mcpTools,
): Promise<TurnResult> {
  let r = await run(i, on);
  const all = { ...r, tools: [...r.tools] };
  for (let round = 0; round < LINT_ROUNDS && !i.signal?.aborted; round++) {
    const touched: Touched = new Map();
    for (const t of r.tools) if (t.ok !== false) touch(touched, t.name, t.input, i.affected);
    if (!touched.size) break;
    const tools = lintTools(i);
    let found = '';
    try {
      await tools.list();
      found = await lintReport((n, x) => tools.call(n, x), touched);
    } catch {
      // a check that cannot run leaves the turn as it is
    } finally {
      tools.close();
    }
    if (!found) break;
    r = await run({ ...i, prompt: found, session: all.session ?? i.session }, on);
    all.text = [all.text, r.text].filter(Boolean).join('\n\n');
    all.tools.push(...r.tools);
    all.session = r.session ?? all.session;
    all.model = r.model ?? all.model;
  }
  return all;
}
// A DeepSeek conversation has no server-side session: Chats keeps it (chats/<id>.context) and passes it whole each turn.
const deepseek: Engine = {
  id: 'deepseek',
  label: `DeepSeek (${DEEPSEEK.model})`,
  available: () => (process.env.OPENCODE_GO_API_KEY ? { ok: true, detail: 'OpenCode Go' } : { ok: false, detail: 'set OPENCODE_GO_API_KEY' }),
  async models() {
    const key = process.env.OPENCODE_GO_API_KEY;
    const only = [{ id: DEEPSEEK.model, name: DEEPSEEK.model, isDefault: true }];
    if (!key) return only;
    const r = await fetch(`${DEEPSEEK.url}/models`, { headers: { authorization: `Bearer ${key}` } }).catch(() => null);
    const data = r?.ok ? ((await r.json()) as { data?: { id: string }[] }).data : null;
    if (!data?.length) return only;
    return data.map((m) => ({ id: m.id, name: m.id, ...(m.id === DEEPSEEK.model ? { isDefault: true } : {}) }));
  },
  async turn(i, on) {
    const key = process.env.OPENCODE_GO_API_KEY;
    if (!key) throw new Error('DeepSeek: set OPENCODE_GO_API_KEY');
    return apiTurn({ url: DEEPSEEK.url.replace(/\/$/, ''), key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, desktopTools(i), i, on);
  },
};

/** The models the service set up in Settings offers on its key, the chosen one first as the default. */
export async function apiModels(): Promise<EngineModel[]> {
  const a = active();
  if ('missing' in a) return [];
  const ids = await listModels(a.provider, a.key, readProviders()).catch(() => [a.model]);
  return [a.model, ...ids.filter((m) => m !== a.model)].map((id, n) => ({ id, name: id, ...(n === 0 ? { isDefault: true } : {}) }));
}

/** The model service the person set up in Settings, on their own key (providers.ts). */
export function apiEngine(tools: (i: TurnInput) => Tools): Engine {
  return {
    id: 'api',
    get label() {
      const a = active();
      return 'missing' in a ? '自己的模型' : `${a.provider.label} · ${a.model}`;
    },
    available: (provider?: string) => {
      const a = active(readProviders(), provider);
      return 'missing' in a ? { ok: false, detail: a.missing } : { ok: true, detail: a.provider.label };
    },
    models: apiModels,
    async turn(i, on) {
      const a = active(readProviders(), i.provider);
      if ('missing' in a) throw new Error(a.missing);
      return apiTurn({ url: a.url, key: a.key, model: i.model ?? a.model, provider: a.provider.id, headers: a.headers }, tools(i), i, on);
    },
  };
}

export const ENGINES: Record<EngineId, Engine> = { api: apiEngine(desktopTools), claude, codex, deepseek };
