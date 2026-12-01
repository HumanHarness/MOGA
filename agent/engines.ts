// Agent engines (DP8): one turn of a conversation, run by a coding agent the person already pays for, or by an API model.
// Every engine works on MOGA through the same MCP server a person's own agent would use (`moga mcp`), so an agent in
// the Studio can do exactly what the CLI can, nothing more.
//   claude    Claude Code, through the Claude Agent SDK, on the person's Claude subscription (their `claude` login)
//   codex     Codex, through `codex app-server`, on the person's ChatGPT subscription (their `codex` login)
//   api       A model service the person brings a key for (providers.ts: DeepSeek, OpenCode Go, OpenRouter, Claude,
//             OpenAI, Gemini, any OpenAI-compatible URL), set up in Settings; MCP tools passed as functions
//   deepseek  The newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), the same way
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { apiTurn, type Tool, type Tools } from './api-chat.ts';
import { active } from './providers.ts';

export type EngineId = 'api' | 'claude' | 'codex' | 'deepseek';
export type { ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
import type { ToolCall, TurnEvent, TurnInput, TurnResult } from './turn.ts';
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
        // MOGA's operations only: the agent edits the project through them, never by writing files itself
        allowedTools: ['mcp__moga'],
        disallowedTools: ['Bash', 'Edit', 'Write', 'NotebookEdit'],
        permissionMode: 'dontAsk',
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
        // the server asks before running something: MOGA's tools are allowed, nothing else
        if (m.id !== undefined && m.method) return send({ id: m.id, result: { decision: m.method.includes('mcp') ? 'accept' : 'decline' } });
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
        const common = { cwd: i.projectDir, approvalPolicy: 'never', sandbox: 'read-only', developerInstructions: i.system };
        const r = thread ? await request('thread/resume', { ...common, threadId: thread }) : await request('thread/start', { ...common, ephemeral: false });
        thread = rec(r.thread).id ?? thread;
        await request('turn/start', { threadId: thread, input: [{ type: 'text', text: i.prompt, text_elements: [] }] });
      })().catch(done);
    });
  },
};

// ---------------------------------------------------------------- DeepSeek on OpenCode Go, with a small MCP client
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
    return ((await this.request('tools/list', {})).tools ?? []) as Tool[];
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
/** MOGA's operations as functions, from the MCP server a person's own agent would use. */
export function mcpTools(i: TurnInput): Tools {
  const mcp = new McpClient(mcpCommand(i));
  return {
    list: () => mcp.start(),
    async call(name, input) {
      const r = await mcp.request('tools/call', { name, arguments: input });
      const text = (r.content ?? [])
        .filter((c: Record<string, any>) => c.type === 'text')
        .map((c: Record<string, any>) => c.text)
        .join('\n');
      return { ok: !r.isError, text };
    },
    close: () => mcp.close(),
  };
}
// A DeepSeek conversation has no server-side session: its history is the chat itself, which the caller passes in the prompt.
const deepseek: Engine = {
  id: 'deepseek',
  label: `DeepSeek (${DEEPSEEK.model})`,
  available: () => (process.env.OPENCODE_GO_API_KEY ? { ok: true, detail: 'OpenCode Go' } : { ok: false, detail: 'set OPENCODE_GO_API_KEY' }),
  async turn(i, on) {
    const key = process.env.OPENCODE_GO_API_KEY;
    if (!key) throw new Error('DeepSeek: set OPENCODE_GO_API_KEY');
    return apiTurn({ url: DEEPSEEK.url.replace(/\/$/, ''), key, model: DEEPSEEK.model }, mcpTools(i), i, on);
  },
};

/** The model service the person set up in Settings, on their own key (providers.ts). */
export function apiEngine(tools: (i: TurnInput) => Tools): Engine {
  return {
    id: 'api',
    get label() {
      const a = active();
      return 'missing' in a ? '自己的模型' : `${a.provider.label} · ${a.model}`;
    },
    available: () => {
      const a = active();
      return 'missing' in a ? { ok: false, detail: a.missing } : { ok: true, detail: a.provider.label };
    },
    async turn(i, on) {
      const a = active();
      if ('missing' in a) throw new Error(a.missing);
      return apiTurn({ url: a.url, key: a.key, model: a.model, headers: a.headers }, tools(i), i, on);
    },
  };
}

export const ENGINES: Record<EngineId, Engine> = { api: apiEngine(mcpTools), claude, codex, deepseek };
