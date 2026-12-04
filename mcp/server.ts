// MOGA MCP server: the core operations, with load_tools and run for the rest (MOGA_MCP_TOOLS=all lists one tool per operation),
// same names, same JSON Schemas, plus use_project. Renders come back as images so a model can look at the frame it changed.
// One server can work on any of the person's projects: it starts on the one it was given (--project, or the folder it
// runs in), else the one opened last, and use_project (or open_project / new_project) moves it to another. So an
// agent set up once, anywhere, can pick a project, make one, and import into it.
import { keepSynced } from '../ops/cloud-sync.ts';
import fs from 'node:fs';
import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { ANY_PROJECT, registry, OPS } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';
import { findProject } from '../ops/project.ts';
import * as projects from '../ops/projects.ts';
import { logError, type LoggedError } from '../core/log.ts';
import { APP_ONLY, CORE, LOAD, REPLACED, RUN, STUDIO_ONLY, catalog } from '../agent/toolset.ts';
import { MODE_TOOLS, modeFunction, modeOf } from '../agent/modes.ts';
import type { Operation } from '../ops/registry.ts';
import { compositionNow, pickLists } from '../agent/composition-index.ts';
import { compactEdit } from './compact.ts';
import type { Doc } from '../core/types.ts';

type Content = { type: 'text'; text: string } | { type: 'image'; mimeType: string; data: string };

/** These pick the project the tools after them work on. */
const SWITCHES = new Set(['open_project', 'new_project']);

const USE_PROJECT = {
  name: 'use_project',
  description:
    'Which project the other tools work on from now: an id from search kind project, its name, or a project folder (one with moga.json; it is remembered as opened). open_project and new_project also switch to the project they open or make. Returns the project and its compositions.',
  inputSchema: {
    type: 'object',
    required: ['project'],
    properties: { project: { type: 'string', description: 'An id from search kind project, or a folder.' } },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

/** What an operation does to the world, as MCP clients read it before calling. */
export function annotations(o: Operation) {
  const readOnly = !o.mutates && !o.writes;
  return { readOnlyHint: readOnly, destructiveHint: !!o.destructive, idempotentHint: readOnly || !!o.idempotent, openWorldHint: !!o.openWorld };
}

/** Every tool at once (MOGA_MCP_TOOLS=all), for a client that wants them listed up front or a directory that grades
 * them; otherwise the core ones, with load_tools and run for the rest, as MOGA's own agent gets them. */
const ALL_TOOLS = process.env.MOGA_MCP_TOOLS === 'all';

/** MCP progress notifications for a call that asked for them (a progress token), at most a few a second. */
function progressOf(
  token: string | number | undefined,
  extra: {
    sendNotification: (n: {
      method: 'notifications/progress';
      params: { progressToken: string | number; progress: number; total?: number; message?: string };
    }) => Promise<void>;
  },
): Pick<Context, 'progress'> | undefined {
  if (token === undefined) return undefined;
  let last = 0;
  return {
    progress: ({ done, total, message }) => {
      const now = Date.now();
      if (now - last < 250 && (total === null || done < total)) return;
      last = now;
      void extra
        .sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: done, ...(total ? { total } : {}), message } })
        .catch(() => {});
    },
  };
}

export function createMcpServer(start: Context | null, by?: Context['by'], lintAtEnd = false, all = ALL_TOOLS) {
  let ctx = start;
  // this connection: its commits form one batch to review, named after the program that connected
  const session = 's' + Math.random().toString(36).slice(2, 10);
  const use = async (dir: string) => {
    if (ctx && path.resolve(dir) === ctx.project.dir) return ctx;
    const next: Context = { ...createContext(dir), ...(by ? { by } : {}), ...(lintAtEnd ? { lintAtEnd } : {}) };
    await ctx?.renderer.close();
    ctx = next;
    return ctx;
  };
  const server = new Server({ name: 'moga', version: '0.1.0' }, { capabilities: { tools: {} }, ...(start && !by ? { instructions: overview(start) } : {}) });
  // an agent answering in a MOGA conversation (by) works on its project: the app's own operations stay out of its tools;
  // what another tool covers (REPLACED) still runs when named, but is not listed: one tool per job
  const offered = registry.operations.filter((o) => !STUDIO_ONLY.has(o.name) && !(o.name in REPLACED) && (!by || !APP_ONLY.has(o.name)));
  const tool = (o: Operation) => ({ name: o.name, description: o.description, inputSchema: o.input, annotations: annotations(o) });
  // MOGA's own agents (by) choose their tools from the whole list themselves
  if (by) all = true;
  // a conversation in a mode (compose, edit), answered by Claude Code or Codex: its few tools, as the api engines send them
  const mode = (() => {
    try {
      return by && start ? modeOf(start.chats.get(by.chat).mode) : undefined;
    } catch {
      return undefined;
    }
  })();
  const modeTools = mode
    ? MODE_TOOLS.map((name) => ({ name, description: modeFunction(name, mode)!.description, inputSchema: modeFunction(name, mode)!.parameters }))
    : undefined;
  const rest = all ? [] : offered.filter((o) => !CORE.includes(o.name)).map((o) => o.name);
  const LOADER = {
    name: LOAD,
    description: `Read the input schemas of more of MOGA's operations, then call one with ${RUN}. The others, by area: ${catalog(rest)}.`,
    inputSchema: {
      type: 'object',
      required: ['names'],
      properties: { names: { type: 'array', items: { type: 'string' }, description: 'Operation names from the list' } },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  };
  const RUNNER = {
    name: RUN,
    description: `Call any operation in ${LOAD}'s list by name with its input. When you know its input (e.g. remove { kind, id }, undo {}) call it directly; otherwise read its schema with ${LOAD} first (a wrong input answers with the schema).`,
    inputSchema: {
      type: 'object',
      required: ['name', 'input'],
      properties: { name: { type: 'string' }, input: { type: 'object' } },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: modeTools ?? [
      ...(by ? [] : [USE_PROJECT]),
      ...offered.filter((o) => all || CORE.includes(o.name)).map(tool),
      ...(rest.length ? [LOADER, RUNNER] : []),
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    let { name, arguments: args } = req.params;
    let via = false;
    try {
      if (name === LOAD) {
        const names = ((args as { names?: unknown })?.names as string[] | undefined) ?? [];
        const text = names
          .map((n) => {
            const o = offered.find((x) => x.name === n) ?? (n in REPLACED ? offered.find((x) => x.name === REPLACED[n]) : undefined);
            return o ? `${o.name}: ${o.description}\ninput: ${JSON.stringify(o.input)}` : `no such operation: ${n}`;
          })
          .join('\n\n');
        return { content: [{ type: 'text', text }] };
      }
      if (name === RUN) {
        const r = (args ?? {}) as { name?: string; input?: Record<string, unknown> };
        if (!r.name || r.name === RUN || r.name === LOAD) throw new Error(`${RUN} takes { name, input }: the name of an operation from ${LOAD}'s list`);
        name = r.name;
        args = r.input ?? {};
        via = true;
      }
      if (name === 'use_project') {
        const p = String((args as { project?: string })?.project ?? '');
        // the project this connection works on, named by its name: nothing to switch
        if (ctx && p.toLowerCase() === ctx.project.name.toLowerCase())
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  name: ctx.project.name,
                  dir: ctx.project.dir,
                  compositions: ctx.project.list('compositions'),
                  note: 'already the project in use',
                }),
              },
            ],
          };
        const named = projects.listProjects().filter((e) => e.name.toLowerCase() === p.toLowerCase());
        const entry = fs.existsSync(path.join(path.resolve(p), 'moga.json'))
          ? projects.openProject(p)
          : named.length === 1
            ? projects.projectById(named[0].id)
            : projects.projectById(p);
        const c = await use(entry.dir);
        projects.openProject(entry.dir);
        // the project as JSON, then what an agent reads before working on it (as the instructions give the first one)
        return {
          content: [
            { type: 'text', text: JSON.stringify({ ...entry, compositions: c.project.list('compositions') }) },
            { type: 'text', text: overview(c) },
          ],
        };
      }
      if (mode && !MODE_TOOLS.includes(name)) throw new Error(`this conversation (${mode}) has only ${MODE_TOOLS.join(', ')}`);
      if (STUDIO_ONLY.has(name)) throw new Error(`${name} is for the person, in the Studio or with the moga command line, not for an agent`);
      if (!ctx && !ANY_PROJECT.has(name)) throw new Error('no project picked yet: search kind project then use_project, or new_project to make one');
      // the project operations read no project of their own
      // an edit answers with what changed (compactEdit): the composition as it was before it
      const edits = !!OPS[name]?.mutates && !!ctx;
      const named = edits ? (((args as Record<string, unknown>)?.composition ?? (args as Record<string, unknown>)?.name) as string | undefined) : undefined;
      const before =
        edits && ctx && typeof named === 'string' && ctx.project.list('compositions').includes(named)
          ? structuredClone(ctx.project.get('compositions', named) as Doc)
          : undefined;
      const raw = await registry.run(name, args || {}, {
        ...(ctx ?? ({} as Context)),
        surface: 'mcp',
        session,
        signal: extra.signal,
        ...progressOf(req.params._meta?.progressToken, extra),
        ...(server.getClientVersion()?.name ? { client: server.getClientVersion()!.name } : {}),
      });
      const result = edits ? compactEdit(raw, named, before) : raw;
      if (SWITCHES.has(name)) await use((result as { dir: string }).dir);
      // compact: an agent reads every answer again on each later step of its turn
      const content: Content[] = [{ type: 'text', text: JSON.stringify(result) }];
      if (OPS[name] && OPS[name].image && ctx) {
        const dir = ctx.project.dir;
        const files = (Array.isArray(result) ? result : [result])
          .map((r) => (r as { file?: string })?.file)
          .filter((f): f is string => !!f)
          .slice(0, 4);
        for (const f of files)
          content.push({
            type: 'image',
            mimeType: /\.jpe?g$/i.test(f) ? 'image/jpeg' : 'image/png',
            data: fs.readFileSync(path.resolve(dir, f)).toString('base64'),
          });
      }
      return { content };
    } catch (e) {
      // through run, a wrong input answers with the schema, so the next call can be right without load_tools
      const o = via && /invalid input/.test((e as Error).message) ? OPS[name] : undefined;
      const schema = o ? `\ninput: ${JSON.stringify(o.input)}` : '';
      return { isError: true, content: [{ type: 'text', text: `${(e as Error).message} [${(e as LoggedError).ref ?? logError(`op.${name}`, e)}]${schema}` }] };
    }
  });
  return { server, current: () => ctx };
}

/** Index budget, in characters, for the compositions an agent sees before it reads anything. */
const OVERVIEW_MAX = 6_000;

/** What an agent knows before its first call, as MOGA's own agent does: the project, each composition as an index
 * (a tree as an editor's timeline shows it, with the assets and token values it uses) while they fit, the rest by
 * name, then the motion presets to pick from. A client puts it in its system prompt. */
export function overview(ctx: Context): string {
  const names = ctx.project.list('compositions');
  const parts = [
    `MOGA project "${ctx.project.name}" is open. Read the index below instead of get_composition; read a part in full with get_composition { name, element }, and where things are on screen with timeline { composition, t }.`,
  ];
  let used = 0;
  const left: string[] = [];
  for (const n of names) {
    const ix = compositionNow(ctx.project, n);
    if (ix && used + ix.length <= OVERVIEW_MAX) {
      parts.push(ix);
      used += ix.length;
    } else left.push(n);
  }
  if (left.length) parts.push(`Other compositions (get_composition { name } reads one): ${left.join(', ')}`);
  // the motion presets to pick from; colour roles are a search away (search kind token)
  const picks = pickLists(ctx.project).replace(/\n<color-roles[\s\S]*<\/color-roles>/, '');
  if (picks) parts.push(picks);
  return parts.join('\n\n');
}

/** The project a server starts on: the one named, the one it runs in, else the one opened last (or none yet). */
function startDir(projectDir?: string): string | null {
  if (projectDir) return projectDir;
  return findProject() ?? projects.listProjects().find((p) => !p.missing)?.dir ?? null;
}

export async function serveStdio(projectDir?: string, by?: Context['by'], lintAtEnd = false) {
  const dir = startDir(projectDir);
  const start: Context | null = dir ? { ...createContext(dir), ...(by ? { by } : {}), ...(lintAtEnd ? { lintAtEnd } : {}) } : null;
  const { server, current } = createMcpServer(start, by, lintAtEnd);
  await server.connect(new StdioServerTransport());
  // an outside agent's MOGA keeps its project synced (auto sync); a chat's own tool server leaves that to moga serve
  if (!by) keepSynced(() => [current()?.project.dir].filter((d): d is string => !!d));
  const bye = async () => {
    await current()?.renderer.close();
    process.exit(0);
  };
  process.stdin.on('close', bye);
  process.on('SIGTERM', bye);
}
