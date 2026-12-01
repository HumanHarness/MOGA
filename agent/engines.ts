// Agent engines (DP8): one turn of a conversation, run by a coding agent the person already pays for, or by an API model.
// Every engine works on MOGA through the same MCP server a person's own agent would use (`moga mcp`). Claude Code and
// Codex run as they are, with every tool they have and the person's own settings (their allow lists, their sandbox):
// MOGA adds its MCP server and allows its tools, and whatever else the agent would ask the person first it asks in the
// conversation (TurnInput.ask), going on once they answer.
//   claude    Claude Code, through the Claude Agent SDK, on the person's Claude subscription (their `claude` login)
//   codex     Codex, through `codex app-server`, on the person's ChatGPT subscription (their `codex` login)
//   deepseek  The newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), with MCP tools passed as functions
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

export type EngineId = 'claude' | 'codex' | 'deepseek';
export type ToolCall = { name: string; input?: unknown; ok?: boolean };
/** Something the agent wants to do that the person's settings do not allow by themselves: a command, an edit. */
export type Ask = { id: string; tool: string; input?: unknown; title?: string };
export type TurnEvent =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCall }
  | { kind: 'ask'; ask: Ask }
  | { kind: 'answered'; id: string; allow: boolean };
export type TurnInput = {
  system: string;
  prompt: string;
  session?: string;
  conversation: string;
  turn?: string;
  projectDir: string;
  repo: string;
  signal?: AbortSignal;
  /** Asks the person whether the agent may do this; resolves with their answer. Without it, the answer is no. */
  ask?: (a: Omit<Ask, 'id'>) => Promise<boolean>;
};
export type TurnResult = { text: string; session?: string; tools: ToolCall[]; model?: string };
export type Engine = {
  id: EngineId;
  label: string;
  available(): { ok: boolean; detail: string };
  turn(i: TurnInput, on: (e: TurnEvent) => void): Promise<TurnResult>;
};

// --by: the commits the agent makes say which conversation turn made them
const mcpCommand = (i: TurnInput) => ({
  command: process.execPath,
  args: [path.join(i.repo, 'cli/moga.ts'), 'mcp', '--project', i.projectDir, ...(i.turn ? ['--by', `${i.conversation}:${i.turn}`] : [])],
});
const onPath = (bin: string) => {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
/** A line on what a tool call would do, for the person to say yes or no to. */
export function describe(tool: string, input: unknown): string {
  const x = rec(input);
  if (Array.isArray(input)) return `${tool} ${input.join(' ')}`;
  if (typeof input === 'string') return `${tool}: ${input}`;
  const what = x.command ?? x.file_path ?? x.path ?? x.url ?? x.pattern ?? x.description;
  return what ? `${tool}: ${Array.isArray(what) ? what.join(' ') : String(what)}` : tool;
}
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

// ---------------------------------------------------------------- Claude Code (subscription)
const claude: Engine = {
  id: 'claude',
  label: 'Claude Code',
  available: () =>
    onPath('claude') ? { ok: true, detail: 'uses your Claude Code login' } : { ok: false, detail: 'install Claude Code and run `claude` once to sign in' },
  async turn(i, on) {
    const sdk = await import('@anthropic-ai/claude-agent-sdk');
    const abort = new AbortController();
    i.signal?.addEventListener('abort', () => abort.abort(), { once: true });
    const q = sdk.query({
      prompt: i.prompt,
      options: {
        cwd: i.projectDir,
        abortController: abort,
        ...(i.session ? { resume: i.session } : {}),
        systemPrompt: { type: 'preset', preset: 'claude_code', append: i.system },
        mcpServers: { moga: { type: 'stdio', ...mcpCommand(i) } },
        // Claude Code as the person runs it: their settings and allow lists, every tool; MOGA's own allowed besides
        settingSources: ['user', 'project', 'local'],
        allowedTools: ['mcp__moga'],
        permissionMode: 'default',
        // what their settings would ask them about, asked in the conversation
        canUseTool: async (tool, input) =>
          (await (i.ask?.({ tool, input, title: describe(tool, input) }) ?? Promise.resolve(false)))
            ? { behavior: 'allow' as const, updatedInput: input }
            : { behavior: 'deny' as const, message: 'The person said no to this in MOGA.' },
      },
    });
    let text = '';
    let session: string | undefined;
    let model: string | undefined;
    const tools: ToolCall[] = [];
    for await (const m of q) {
      const msg = rec(m);
      if (msg.type === 'system' && msg.subtype === 'init') {
        session = msg.session_id;
        model = msg.model;
      }
      if (msg.type === 'assistant')
        for (const b of rec(msg.message).content ?? []) {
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
      if (msg.type === 'result') {
        session = msg.session_id ?? session;
        if (msg.subtype !== 'success') throw new Error(`Claude Code: ${msg.subtype}${msg.errors ? ': ' + msg.errors.join('; ') : ''}`);
        if (!text && msg.result) text = msg.result;
      }
    }
    return { text, session, tools, model };
  },
};

// ---------------------------------------------------------------- Codex (subscription), JSON-RPC over stdio
const codex: Engine = {
  id: 'codex',
  label: 'Codex',
  available: () => (onPath('codex') ? { ok: true, detail: 'uses your Codex login' } : { ok: false, detail: 'install Codex and run `codex login`' }),
  turn(i, on) {
    const mcp = mcpCommand(i);
    const child: ChildProcess = spawn(
      'codex',
      ['app-server', '-c', `mcp_servers.moga.command=${JSON.stringify(mcp.command)}`, '-c', `mcp_servers.moga.args=${JSON.stringify(mcp.args)}`],
      { cwd: i.projectDir, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let next = 1;
    const pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
    const send = (m: unknown) => child.stdin!.write(JSON.stringify(m) + '\n');
    const request = (method: string, params: unknown) =>
      new Promise<any>((ok, fail) => {
        const id = next++;
        pending.set(id, { ok, fail });
        send({ id, method, params });
      });
    let stderr = '';
    child.stderr!.on('data', (d: Buffer) => (stderr = (stderr + d).slice(-2000)));
    return new Promise<TurnResult>((resolve, reject) => {
      let text = '';
      let thread = i.session;
      const tools: ToolCall[] = [];
      const done = (err?: Error) => {
        child.kill('SIGTERM');
        if (err) reject(err);
        else resolve({ text, session: thread, tools });
      };
      child.on('error', (e) => done(new Error(`Codex: ${e.message}`)));
      child.on('exit', (code) => pending.size && done(new Error(`Codex exited (${code}): ${stderr.trim()}`)));
      i.signal?.addEventListener('abort', () => done(new Error('stopped')), { once: true });
      readline.createInterface({ input: child.stdout! }).on('line', (line) => {
        let m: Record<string, any>;
        try {
          m = JSON.parse(line);
        } catch {
          return;
        }
        if (m.id !== undefined && pending.has(m.id)) {
          const p = pending.get(m.id)!;
          pending.delete(m.id);
          return m.error ? p.fail(new Error(`Codex: ${m.error.message ?? JSON.stringify(m.error)}`)) : p.ok(m.result);
        }
        // the server asks before running something its policy does not allow: MOGA's tools go ahead; the rest is the person's call
        if (m.id !== undefined && m.method) {
          const q = rec(m.params);
          if (m.method.includes('mcp')) return send({ id: m.id, result: { decision: 'accept' } });
          const tool = m.method.includes('fileChange') || m.method.includes('applyPatch') ? 'Edit' : 'Bash';
          const input = q.command ?? q.changes ?? q;
          void (i.ask?.({ tool, input, title: describe(tool, input) }) ?? Promise.resolve(false)).then((yes) =>
            send({ id: m.id, result: { decision: yes ? 'accept' : 'decline' } }),
          );
          return;
        }
        const params = rec(m.params);
        if (m.method === 'item/completed') {
          const item = rec(params.item);
          if (item.type === 'agentMessage' && item.text) {
            text += (text ? '\n\n' : '') + item.text;
            on({ kind: 'text', text: item.text });
          }
          if (item.type === 'mcpToolCall') {
            const call = { name: String(item.tool), input: item.arguments, ok: item.status === 'completed' };
            tools.push(call);
            on({ kind: 'tool', call });
          }
        }
        if (m.method === 'turn/completed') {
          const turn = rec(params.turn);
          done(turn.status === 'failed' ? new Error(`Codex: ${rec(turn.error).message ?? 'turn failed'}`) : undefined);
        }
      });
      (async () => {
        await request('initialize', { clientInfo: { name: 'moga', title: 'MOGA', version: '1' }, capabilities: null });
        send({ method: 'initialized' });
        // the person's own approval policy and sandbox (their Codex config), not MOGA's
        const common = { cwd: i.projectDir, developerInstructions: i.system };
        const r = thread ? await request('thread/resume', { ...common, threadId: thread }) : await request('thread/start', { ...common, ephemeral: false });
        thread = rec(r.thread).id ?? thread;
        await request('turn/start', { threadId: thread, input: [{ type: 'text', text: i.prompt, text_elements: [] }] });
      })().catch(done);
    });
  },
};

// ---------------------------------------------------------------- DeepSeek on OpenCode Go, with a small MCP client
type McpTool = { name: string; description?: string; inputSchema: unknown };
class McpClient {
  private child: ChildProcess;
  private next = 1;
  private pending = new Map<number, (m: Record<string, any>) => void>();
  constructor(cmd: { command: string; args: string[] }) {
    this.child = spawn(cmd.command, cmd.args, { stdio: ['pipe', 'pipe', 'ignore'] });
    readline.createInterface({ input: this.child.stdout! }).on('line', (line) => {
      try {
        const m = JSON.parse(line);
        this.pending.get(m.id)?.(m);
        this.pending.delete(m.id);
      } catch {
        // not a message
      }
    });
  }
  request(method: string, params: unknown): Promise<Record<string, any>> {
    const id = this.next++;
    return new Promise((ok, fail) => {
      this.pending.set(id, (m) => (m.error ? fail(new Error(m.error.message)) : ok(m.result)));
      this.child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }
  async start() {
    await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'moga-studio', version: '1' } });
    this.child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    return ((await this.request('tools/list', {})).tools ?? []) as McpTool[];
  }
  close() {
    this.child.stdin!.end();
    this.child.kill('SIGTERM');
  }
}

export const DEEPSEEK = {
  url: process.env.MOGA_AGENT_URL || 'https://opencode.ai/inference/go/v1',
  model: process.env.MOGA_AGENT_MODEL || 'deepseek-v4.1-flash',
};
type Msg = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: unknown[]; tool_call_id?: string };
// A DeepSeek conversation has no server-side session: its history is the chat itself, which the caller passes in the prompt.
const deepseek: Engine = {
  id: 'deepseek',
  label: `DeepSeek (${DEEPSEEK.model})`,
  available: () => (process.env.OPENCODE_GO_API_KEY ? { ok: true, detail: 'OpenCode Go' } : { ok: false, detail: 'set OPENCODE_GO_API_KEY' }),
  async turn(i, on) {
    const key = process.env.OPENCODE_GO_API_KEY;
    if (!key) throw new Error('DeepSeek: set OPENCODE_GO_API_KEY');
    const mcp = new McpClient(mcpCommand(i));
    try {
      const list = await mcp.start();
      const tools = list.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
      const messages: Msg[] = [
        { role: 'system', content: i.system },
        { role: 'user', content: i.prompt },
      ];
      const calls: ToolCall[] = [];
      let text = '';
      for (let step = 0; step < 24; step++) {
        if (i.signal?.aborted) throw new Error('stopped');
        const res = await fetch(DEEPSEEK.url.replace(/\/$/, '') + '/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-opencode-session': `moga-chat-${i.conversation}` },
          body: JSON.stringify({ model: DEEPSEEK.model, messages, tools, tool_choice: 'auto' }),
          signal: i.signal,
        });
        const body = rec(await res.json());
        if (!res.ok) throw new Error(`DeepSeek answered ${res.status}: ${rec(body.error).message ?? JSON.stringify(body).slice(0, 300)}`);
        const msg = rec(rec(body.choices?.[0]).message);
        messages.push({ role: 'assistant', content: msg.content ?? null, ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}) });
        if (msg.content) {
          text += (text ? '\n\n' : '') + msg.content;
          on({ kind: 'text', text: msg.content });
        }
        if (!msg.tool_calls?.length) return { text, tools: calls, model: DEEPSEEK.model };
        for (const tc of msg.tool_calls) {
          let input: unknown = {};
          try {
            input = JSON.parse(tc.function.arguments || '{}');
          } catch {
            // the model sent broken arguments: the tool reports it
          }
          const r = await mcp
            .request('tools/call', { name: tc.function.name, arguments: input })
            .catch((e: Error) => ({ isError: true, content: [{ type: 'text', text: e.message }] }));
          const call = { name: tc.function.name, input, ok: !r.isError };
          calls.push(call);
          on({ kind: 'tool', call });
          const out = (r.content ?? [])
            .filter((c: Record<string, any>) => c.type === 'text')
            .map((c: Record<string, any>) => c.text)
            .join('\n');
          messages.push({ role: 'tool', tool_call_id: tc.id, content: out.slice(0, 20000) || '(no output)' });
        }
      }
      return { text: text || '(stopped after 24 tool steps)', tools: calls, model: DEEPSEEK.model };
    } finally {
      mcp.close();
    }
  },
};

export const ENGINES: Record<EngineId, Engine> = { claude, codex, deepseek };
