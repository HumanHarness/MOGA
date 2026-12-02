// File tools for the engines MOGA runs itself (DP8): the `api` and `deepseek` engines get pi's read, write, edit, bash,
// grep, find and ls (@mariozechner/pi-coding-agent), so they read and change files the way Claude Code and Codex do.
// Their own permissions stand in for the settings those agents have: reading and changing files in the project, and
// reading the product codebases linked to it, go ahead; a command, or a change or read anywhere else, is the person's
// call (TurnInput.ask).
import path from 'node:path';
import type { Tool, Tools } from './api-chat.ts';
import type { TurnInput } from './turn.ts';

type PiTool = {
  name: string;
  description: string;
  parameters: unknown;
  execute(id: string, params: any, signal?: AbortSignal): Promise<{ content: { type: string; text?: string; mimeType?: string }[] }>;
};
const READS = new Set(['read', 'grep', 'find', 'ls']);
const WRITES = new Set(['write', 'edit']);

const within = (dir: string, p: string) => {
  const r = path.relative(dir, p);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
};
/** Whether this call may run without asking the person. */
export function allowedAlone(tool: string, input: Record<string, unknown>, projectDir: string, dirs: string[] = []): boolean {
  const target = path.resolve(projectDir, typeof input.path === 'string' ? input.path : '.');
  if (WRITES.has(tool)) return within(projectDir, target);
  if (READS.has(tool)) return [projectDir, ...dirs].some((d) => within(d, target));
  return false;
}

/** pi's file and shell tools, rooted at the project, as a tool source for apiTurn. */
export function fileTools(i: TurnInput): Tools {
  let tools: Promise<PiTool[]> | undefined;
  const load = () =>
    (tools ??= import('@mariozechner/pi-coding-agent').then(
      (pi) =>
        [
          pi.createReadTool(i.projectDir, { autoResizeImages: false }),
          pi.createWriteTool(i.projectDir),
          pi.createEditTool(i.projectDir),
          pi.createBashTool(i.projectDir),
          pi.createGrepTool(i.projectDir),
          pi.createFindTool(i.projectDir),
          pi.createLsTool(i.projectDir),
        ] as unknown as PiTool[],
    ));
  return {
    async list() {
      return (await load()).map((t): Tool => ({ name: t.name, description: t.description, inputSchema: t.parameters }));
    },
    async call(name, input) {
      const tool = (await load()).find((t) => t.name === name);
      if (!tool) return { ok: false, text: `no tool ${name}` };
      const args = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
      if (!allowedAlone(name, args, i.projectDir, i.dirs)) {
        const title = typeof args.command === 'string' ? `${name}: ${args.command}` : `${name}: ${String(args.path ?? '')}`;
        const yes = await (i.ask?.({ tool: name, input, title }) ?? Promise.resolve(false));
        if (!yes) return { ok: false, text: 'The person said no to this in MOGA.' };
      }
      const r = await tool.execute(`moga-${name}`, args, i.signal);
      const text = r.content
        .map((c) => (c.type === 'text' ? c.text : `[${c.mimeType ?? c.type}: not shown to this model]`))
        .filter(Boolean)
        .join('\n');
      return { ok: true, text };
    },
    close() {},
  };
}

/** Two tool sources as one: MOGA's operations first, the file tools after. */
export function joinTools(a: Tools, b: Tools): Tools {
  let owner = new Map<string, Tools>();
  return {
    async list() {
      const [x, y] = await Promise.all([a.list(), b.list()]);
      owner = new Map([...y.map((t) => [t.name, b] as const), ...x.map((t) => [t.name, a] as const)]);
      const seen = new Set(x.map((t) => t.name));
      return [...x, ...y.filter((t) => !seen.has(t.name))];
    },
    call: (name, input) => (owner.get(name) ?? a).call(name, input),
    close() {
      a.close();
      b.close();
    },
  };
}
