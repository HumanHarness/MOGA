import { changedRules } from '../ops/tsx-rules.ts';
// MOGA MCP server: the core operations, with load_tools and run for the rest (MOGA_MCP_TOOLS=all lists one tool per operation),
// same names, same JSON Schemas, plus use_project. Renders come back as images so a model can look at the frame it changed.
// One server is one agent's connection (door.ts, http.ts), and can work on any of the person's projects: use_project (or
// open_project / new_project) moves it to another, and no other connection with it. So an agent set up once, anywhere, can
// pick a project, make one, and import into it.
import fs from 'node:fs';
import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { registry, OPS, runsAnywhere } from '../ops/registry.ts';
import { renamedArgs } from '../ops/registry/renamed-args.ts';
import { createContext, type Context } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import * as projects from '../ops/projects.ts';
import { logError, type LoggedError } from '../core/log.ts';
import { AGENT_OPS, CORE, LOAD, OUTSIDE_OPS, RUN, catalog, notForAgents, batchSchema, cameraDiscovery } from '../agent/toolset.ts';
import { CAMERA_GUIDE, MODE_CAMERA, MODE_TOOLS, modeFunction, modeOf } from '../agent/modes.ts';
import { MARKETPLACE } from '../agent/design-system.ts';
import { checkedInput } from '../ops/registry/coerce.ts';
import type { Operation } from '../ops/registry.ts';
import { compositionNow, pickLists } from '../agent/composition-index.ts';
import { tsxNames } from '../ops/tsx-list.ts';
import { AGAIN, type Again } from './channel.ts';
import { compactEdit } from './compact.ts';
import { unreadCount } from '../ops/inbox.ts';
import { wasMade } from '../ops/history-note.ts';
import { brokenNow, checkpointLocked, commits, commitsAfter, head } from '../ops/history.ts';

type Content = { type: 'text'; text: string } | { type: 'image'; mimeType: string; data: string };

/** An outside agent's own tools: CORE, and what making a film takes besides its own file tools, so a first film needs
 * no load_tools. It changes a composition as its file (compositions/<name>.tsx, a new file a new composition), and
 * lint answers what does not compile (issue #1905). A font it names is copied in by add_font: the installed file is outside
 * the folder a sandboxed agent may touch. */
const EDITOR_OUTSIDE = new Set([
  'list_projects',
  'new_project',
  'jobs',
  'cancel',
  'unfinished_exports',
  'inbox',
  'wait_feedback',
  'info',
  'add_font',
  'list_fonts',
  'open_sample',
]);
export const MCP_CORE = [...CORE, 'inbox', 'timeline', 'element_params', 'note', 'render', 'jobs', 'link'];

/** These pick the project the tools after them work on. */
const SWITCHES = new Set(['open_project', 'new_project', 'open_sample']);

const USE_PROJECT = {
  name: 'use_project',
  description:
    'Which project the other tools work on from now: an id from search kind project, its name, or a project folder (one with moga.json; it is remembered as opened). open_project, new_project and open_sample also switch to the project they open or make. Returns the project and its compositions.',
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

type Options = {
  by?: Context['by'];
  lintAtEnd?: boolean;
  /** Every tool at once (MOGA_MCP_TOOLS=all), for a client that wants them listed up front or a directory that grades
   * them; otherwise the core ones, with load_tools and run for the rest, as MOGA's own agent gets them. */
  allTools?: boolean;
  /** The connection's name, the same when it comes back after a loss. */
  session?: string;
  /** It stays on the project it starts on. */
  fixedProject?: boolean;
  /** A project by its folder, as the serve has it open: its renderer and conversations are everybody's on it. */
  contextOf?: (dir: string) => Context;
  /** Told when the connection works on another project. */
  moved?: (dir: string) => void;
};

export function createMcpServer(start: Context | null, options: Options = {}) {
  const { by, lintAtEnd, allTools, fixedProject, contextOf = (dir) => createContext(dir, { opened: true }), moved } = options;
  const all = !!by || !!allTools;
  // a project an outside agent opens is converted to TSX; a chat's agent leaves that to whoever has the project open
  const mine = (c: Context): Context => ({ ...c, ...(by ? { by, opened: false } : {}), ...(lintAtEnd ? { lintAtEnd } : {}) });
  const first = start && mine(start);
  let current = first;
  // this connection: its commits form one batch to review, named after the program that connected
  const session = options.session ?? 's' + Math.random().toString(36).slice(2, 10);
  /** Versions that do not parse this connection was told of, by content. */
  const toldBroken = new Set<string>();
  const use = (dir: string) => {
    if (current && path.resolve(dir) === current.project.dir) return current;
    current = mine(contextOf(dir));
    moved?.(current.project.dir);
    return current;
  };
  const server = new Server(
    { name: 'moga', version: '0.1.0' },
    { capabilities: { tools: {} }, ...(by ? {} : { instructions: first ? overview(first) : guide() }) },
  );
  // an agent gets the operations pinned for agents (agent/tools.json); one connected from outside also picks its project
  // and follows its jobs, while one answering in a MOGA conversation (by) works on that conversation's project
  const exposed = (name: string) => AGENT_OPS.has(name) || (!by && (allTools ? OUTSIDE_OPS : EDITOR_OUTSIDE).has(name));
  const offered = registry.operations.filter((o) => !(fixedProject && SWITCHES.has(o.name)) && exposed(o.name));
  const tool = (o: Operation) => ({ name: o.name, description: o.description, inputSchema: o.input, annotations: annotations(o) });
  const mode = by && first ? modeOf(first.chats.get(by.chat).mode) : undefined;
  const camera = offered.filter((o) => MODE_CAMERA.includes(o.name)).map((o) => o.name);
  const allowed = (name: string) => {
    if (mode && !MODE_TOOLS.includes(name) && !camera.includes(name))
      throw new Error(`Unavailable in ${mode}: ${name}. Edit the composition's TSX for layer changes. Camera operations: ${camera.join(', ')}.`);
    if (fixedProject && (name === 'use_project' || SWITCHES.has(name))) throw new Error('This MCP address belongs to the open desktop project.');
    if (name === 'use_project' && !by) return;
    if (!exposed(name) && (Object.hasOwn(OPS, name) || name === 'use_project')) throw new Error(notForAgents(name));
    if (!Object.hasOwn(OPS, name)) throw new Error(`unknown operation "${name}"`);
  };
  const modeTools = mode
    ? [
        ...offered
          .filter((o) => MODE_TOOLS.includes(o.name))
          .map((o) => {
            const f = modeFunction(o.name);
            return f ? { ...tool(o), description: f.description, inputSchema: f.parameters } : tool(o);
          }),
        ...cameraDiscovery(camera, true).map((t) => ({
          ...t,
          annotations: { readOnlyHint: t.name === LOAD, destructiveHint: false, idempotentHint: t.name === LOAD, openWorldHint: false },
        })),
      ]
    : undefined;
  const rest = all ? [] : offered.filter((o) => !MCP_CORE.includes(o.name)).map((o) => o.name);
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
    description: `Call any operation in ${LOAD}'s list by name with its input. When you know its input (e.g. timeline { composition }) call it directly; otherwise read its schema with ${LOAD} first (a wrong input answers with the schema). Steps that follow one another (lint, look, render) go in one call as calls: [{ name, input }, …]: permissions and schemas are checked first. A runtime failure stops the remaining steps and keeps earlier commits.`,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        input: { type: 'object' },
        calls: batchSchema,
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: modeTools ?? [
      ...(by || fixedProject ? [] : [USE_PROJECT]),
      ...offered.filter((o) => all || MCP_CORE.includes(o.name)).map(tool),
      ...(rest.length ? [LOADER, RUNNER] : []),
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const { name, arguments: args } = req.params;
    // sent again after a loss: it is for the project it was for then, wherever this connection is by now
    const again = req.params._meta?.[AGAIN] as Again | undefined;
    const elsewhere = again && again.project !== (current?.project.dir ?? null);
    const id = `${session}:${extra.requestId}`;
    const at: Place = { ctx: elsewhere ? (again.project ? mine(contextOf(again.project)) : null) : current, id, again: !!again };
    if (name === LOAD) return call(name, args ?? {}, undefined, extra, false, at);
    const via = name === RUN;
    const batch = via && args && 'calls' in args;
    let steps;
    try {
      steps = prepare(via ? args : { name, input: args }, allowed);
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: `${(e as Error).message} [${logError('mcp.preflight', e)}]` }] };
    }
    if (batch) {
      const content: Content[] = [];
      for (const [k, { name: step, input }] of steps.entries()) {
        at.id = `${id}/${k}`;
        const one = await call(step, input, k === 0 ? req.params._meta?.progressToken : undefined, extra, true, at);
        const [first, ...more] = one.content;
        const head = `${k + 1}/${steps.length} ${step}: `;
        content.push(first.type === 'text' ? { type: 'text', text: head + first.text } : first, ...more);
        if (one.isError) {
          if (k < steps.length - 1)
            content.push({
              type: 'text',
              text: `stopped: ${steps
                .slice(k + 1)
                .map((x) => x?.name)
                .join(', ')} did not run`,
            });
          return { isError: true, content };
        }
      }
      return { content };
    }
    return call(steps[0]!.name, steps[0]!.input, req.params._meta?.progressToken, extra, via, at);
  });
  /** Who is connected here, as the history and the notes know it. */
  const caller = () => {
    const client = server.getClientVersion()?.name;
    return { surface: 'mcp' as const, session, ...(client ? { client } : {}) };
  };
  /** The files whose version now does not parse, said once to each connection: the preview keeps the one before. */
  const broken = (on: Context | null) => {
    if (!on?.project?.dir) return {};
    const files = [...brokenNow(on.project)].filter(([f, h]) => !toldBroken.has(`${on.project.dir}:${f}:${h}`));
    for (const [f, h] of files) toldBroken.add(`${on.project.dir}:${f}:${h}`);
    return files.length ? { broken: files.map(([f]) => f) } : {};
  };
  /** One operation's answer as MCP sends it. via: called through run, so a wrong input answers with its schema. */
  const call = async (
    name: string,
    args: Record<string, unknown>,
    token: string | number | undefined,
    extra: Parameters<typeof progressOf>[1] & { signal: AbortSignal },
    via: boolean,
    at: Place,
  ): Promise<{ isError?: boolean; content: Content[] }> => {
    const { ctx } = at;
    try {
      if (name === LOAD) {
        const names = args.names;
        if (!Array.isArray(names) || !names.length || !names.every((n) => typeof n === 'string'))
          throw new Error('load_tools takes names: a nonempty list of operation names');
        if (mode) for (const n of names) allowed(n);
        const text = names
          .map((n) => {
            const f = mode && modeFunction(n);
            if (f) return `${n}: ${f.description}\ninput: ${JSON.stringify(f.parameters)}`;
            const o = offered.find((x) => x.name === n);
            return o ? `${o.name}: ${o.description}\ninput: ${JSON.stringify(o.input)}` : Object.hasOwn(OPS, n) ? notForAgents(n) : `no such operation: ${n}`;
          })
          .join('\n\n');
        return { content: [{ type: 'text', text }] };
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
                  compositions: tsxNames(ctx.project),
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
        const c = (at.ctx = use(entry.dir));
        projects.openProject(entry.dir);
        // the project as JSON, then what an agent reads before working on it (as the instructions give the first one)
        return {
          content: [
            { type: 'text', text: JSON.stringify({ ...entry, compositions: tsxNames(c.project) }) },
            { type: 'text', text: overview(c) },
          ],
        };
      }
      if (!ctx && !runsAnywhere(name, args))
        throw new Error(
          'no project picked yet: search { kind: "project" } lists them and use_project { project } picks one, or new_project { name } makes one',
        );
      if (at.again) {
        const done = madeBefore(ctx, name, at.id);
        if (done) return done;
      }
      // the project operations read no project of their own
      // an edit answers with what changed (compactEdit): the composition as it was before it
      const edits = !!OPS[name]?.mutates && !!ctx;
      const named = edits ? (((args as Record<string, unknown>)?.composition ?? (args as Record<string, unknown>)?.name) as string | undefined) : undefined;
      // versions are pinned from the history: what was written by nobody named is recorded first (issue #2043)
      if (name === 'link' && (args as Record<string, unknown>)?.compare !== undefined && ctx) await checkpointLocked(ctx.project);
      const project = edits ? ctx?.project : undefined;
      // the history's last version before it, so the answer can name the versions this call made (a reply cites them)
      const was = project ? (head(project)?.id ?? null) : undefined;
      const called: Context = {
        ...(ctx ?? ({} as Context)),
        ...caller(),
        call: at.id,
        signal: extra.signal,
        ...progressOf(token, extra),
      };
      const raw = await registry.run(name, args || {}, called);
      const writes = project && was !== undefined ? commitsAfter(project, was).filter((c) => c.author.session === session) : [];
      const made = writes.map((c) => c.id);
      const result = edits ? compactEdit(raw, named, made) : raw;
      if (result && typeof result === 'object' && !Array.isArray(result)) {
        const paths = writes.flatMap((c) => c.changes.map((x) => x.path)).filter((f) => f.endsWith('.tsx') || f === 'lint/rules.json');
        if (paths.length) {
          const notes = await changedRules(called.project.dir, paths).catch((e: Error) => 'Check failed after saving: ' + e.message);
          if (notes) (result as Record<string, unknown>).diagnostics = notes;
        }
        // a person reviewing while the agent edits: each edit, and the lint an outside agent calls after writing a file
        // itself, says how many notes have news for it (ops/inbox.ts)
        const n = edits || (name === 'lint' && !by) ? unreadCount(called) : 0;
        if (n) (result as Record<string, unknown>).inbox = n;
        Object.assign(result, broken(ctx));
      }
      if (SWITCHES.has(name)) at.ctx = use((result as { dir: string }).dir);
      // compact: an agent reads every answer again on each later step of its turn
      const content: Content[] = [{ type: 'text', text: JSON.stringify(result) }];
      if (OPS[name] && OPS[name].image) {
        // before a project is picked, a picture is named by its whole path
        const dir = ctx?.project.dir ?? '';
        const files = (Array.isArray(result) ? result : [result])
          .map((r) => (r as { file?: string })?.file)
          .filter((f): f is string => !!f)
          .slice(0, 4);
        for (const f of files)
          content.push({
            type: 'image',
            mimeType: /\.jpe?g$/i.test(f) ? 'image/jpeg' : /\.webp$/i.test(f) ? 'image/webp' : 'image/png',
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
  };
  return { server, current: () => current };
}

/** Where one call works: on `ctx`'s project, which use_project changes for the steps after it. `id`: the call, by its
 * connection and its request; `again`: another serve may have made it already. */
type Place = { ctx: Context | null; id: string; again: boolean };

/** What a call sent again after its serve was lost is answered with when it is not to be made now: its change, when the
 * history has it (formal/shared-serve/Serve.tla SentAgain); or, of what no history tells, that it is not known. */
function madeBefore(ctx: Context | null, name: string, id: string): { isError?: boolean; content: Content[] } | undefined {
  const op = OPS[name];
  const text = (t: string): Content[] => [{ type: 'text', text: t }];
  if (op?.mutates && ctx) {
    const made = commits(ctx.project)
      .filter((c) => c.call === id)
      .map((c) => c.id);
    return made.length || wasMade(ctx.project.dir, id)
      ? { content: text(JSON.stringify(compactEdit({ note: 'made; MOGA restarted before it answered' }, undefined, made))) }
      : undefined;
  }
  if (op?.writes && !op.idempotent)
    return { isError: true, content: text(`MOGA restarted while ${name} ran, and what it had done is not known: look before you call it again`) };
}

/** Check every step against the same permissions as a direct call before even the first
 * operation runs. Project-dependent errors (such as an unknown layer) still stop in order. */
function prepare(request: Record<string, unknown> | undefined, allowed: (name: string) => void) {
  if (!request) throw new Error('run takes {name,input} or {calls:[{name,input}, …]}');
  const batch = 'calls' in request;
  const steps = batch ? request.calls : [request];
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > batchSchema.maxItems || (batch && Object.keys(request).length !== 1))
    throw new Error(`Give only calls with 1–${batchSchema.maxItems} steps.`);
  return steps.map((step, k) => {
    const prefix = batch ? `${k + 1}/${steps.length} ${typeof step?.name === 'string' ? step.name : '?'}: nothing ran. ` : '';
    if (
      !step ||
      typeof step.name !== 'string' ||
      !step.name ||
      step.name === LOAD ||
      step.name === RUN ||
      Object.keys(step).some((key) => key !== 'name' && key !== 'input')
    )
      throw new Error(prefix + 'Expected {name,input} for one operation. Do not nest run or load_tools.');
    const name: string = step.name;
    try {
      allowed(name);
    } catch (e) {
      throw new Error(prefix + (e as Error).message);
    }
    const op = OPS[name];
    const input = step.input === undefined ? {} : unwrap(step.input, op);
    if (!input) throw new Error(prefix + 'Expected an input object for ' + name);
    if (name === 'use_project' && (typeof input.project !== 'string' || !input.project.trim())) throw new Error(prefix + 'use_project requires project');
    if (batch && op) {
      const copy = structuredClone(input);
      const value = renamedArgs(copy, op.input) ?? copy;
      try {
        checkedInput(op, value);
      } catch (e) {
        throw new Error(prefix + (e as Error).message);
      }
    }
    return { name, input };
  });
}

/** An operation's input as a model sometimes sends it: wrapped in { input } as run takes it, or as JSON text. An
 * operation that takes a field called input gets it as it is. */
export function unwrap(v: unknown, op?: Operation): Record<string, unknown> | undefined {
  let x = v;
  if (typeof x === 'string') {
    try {
      x = JSON.parse(x);
    } catch {
      return undefined;
    }
  }
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined;
  const o = x as Record<string, unknown>;
  if (!op?.input.properties.input && Object.keys(o).length === 1 && 'input' in o) return unwrap(o.input, op);
  return o;
}

/** What an agent connected from outside reads first (the server's instructions): how to make a film in few calls. Kept
 * short; the details are in the guides (skills/<name>/SKILL.md), read on demand with search by ref. MOGA's own agent has its
 * own system prompt (agent/chat.ts). */
export const guide = (guides = guideNames()) => `How to work with MOGA, in few calls:
- Draw any outline with <Path d="…"> relative to x,y. Keyframe d with matching anchors or use <Morph> for different outlines. convert_path turns a static Rect, Ellipse, Star or Polygon into a Path.
- Build in a few large calls, not many small ones. An empty project holds nothing to find: do not list its templates, tokens or examples. Read a guide only for its details, all you need in one call: search { ref: ["skill:elements", "skill:html-page"] }. Guides: ${guides}.
- ${MARKETPLACE} Ask with your own question tool, or in your reply when you have none. This works before a project is picked, except hub_import.
- The person's own footage, pictures and music are on this computer: find them with search { kind: "computer_file", q: "coffee", filter: { dir: "/Users/me/Desktop", kind: "video" } } (no q: newest first; no dir: the home folder; a word that finds nothing may not be in the name, so list without q), see up to 16 at once with look { file: [paths] } to choose, then import_file { path } each one you use, or a whole folder of footage. A video is linked where it is and never copied (leave copy out). Its answer has src, which a composition writes as it is. All but import_file work before a project is picked. What is in the project already: search { kind: ["reference", "media"] }.
- In TSX use blend="overlay" or blend="softLight" on a layer or Group. On a colour key, colorSpace:"oklab" or "lch" changes the segment into that key, including matching gradient stops. Omit it for premultiplied sRGB. If look reports unsupportedGlyphs for CBDT or OpenType-SVG, choose a COLR or outline font.
- Unknown keyframe fields fail TSX lint. For a position tangent in pixels write path: { out: [40, 0] } or path: { in: [-40, 0] }. Top-level out and in control timing for a segment ending with ease: "bezier". See search { ref: "skill:elements" } for font and render diagnostics.
- On TSX Text, use marks={[{text:"red",color:"#f00"},{text:"blue",color:"#00f"}]} for separate colours, or mark and markColor for one animated highlight. With path={ref("line")}, pathOffset="50px" stays 50 pixels along it as it changes, pathOffset={0.25} stays a quarter along it, and baselineShift={8} moves across it (down on a rightward line). Keep typed for typing.
- For TSX cuts use camera_rig {composition, at, cuts: true} for the camera filming then (active), the gaps and effective [start,end) frames; add camera to inspect one Camera even while another films; focus there says what it follows and px, the distance in focus. move_camera {composition, camera, focus} follows a layer (null: back to its distance, kept whole meanwhile). To follow a moving layer never bake keys: move_camera {composition, camera, follow: {on, bounce, duration, offset}} (null stops, keeping its place); camera_rig answers follow.point and follow.eye. For a moving Camera key position with [{at,value:[x,y,z]}] and write orient="path" with no target; to aim, write target={[x,y,z]} with no orient; with neither it turns by its own rotation. Inspect world.forward at turns.
- ${CAMERA_GUIDE} Use look to check the frames.
- Follow a sibling Path with motionPath={ref("route")} and motionProgress keyed from 0 to 1 by arc length. Omit position, x, y and parent on the moving element. TSX spring damping is a ratio c/(2√(km)), stiffness is k/m (m=1, k=400, c=40 gives damping 1). See skill:elements.
- For shared TSX controls, write a <Null id="rig" controls={{"turn":{"type":"number","default":8,"min":-60,"max":60}}} /> before the elements it drives, and drive an attribute with an expression: yaw={t => prop("rig","turn")}, or several inputs: prop("rig","turn") + prop("rig","bias"). element_params shows what drives what. Use link to cite the edited attribute.
- For TSX mappings, inspect element_params.drivers, then element_params with proposeMapping {attr, driver, driverAttr, curve}: its value is the attribute's new text and expected the text it replaces; write it into the file. Keep existing keys. Use link {composition, element, attr, t}, link {composition, diff} or link {compare, t} with 2–4 saved versions to return a desktop or web URL. Give explicit versions for chat replay.
- If your file tools write only in your workspace, give new_project a dir in it: without one the project goes to the MOGA home, where you could not edit its files. Text needs no font set up: with no font named, Chinese, Japanese and emoji draw too (Korean needs a font).
- A composition is a TSX file, compositions/<name>.tsx: change it with your own file tools, every change in one edit, the ids kept; a new file is a new composition (<Composition id width height fps duration background>, even width and height, fps 1 to 120). lint { composition } answers what the compiler refuses in it: call it after each write.
- In TSX, write start, duration and keyframe or marker at in seconds (2.5) or whole frames ("75f" at 30 fps). Keyframes and a component's t count from the element's start. t is in seconds. x, y are pixels of the parent from its top-left corner (y down), placing the element's centre; rotate is clockwise degrees, opacity 0 to 1. Colours are sRGB (#hex) or tokens ({md.sys.color.primary}) resolved for the theme shown, light or dark. Each edit is one version in the history: the person can undo it in the Studio, and look { composition, t, against: "<its commit>^" } shows it before and after.
- Build with elements. A composition is a TSX file (compositions/<name>.tsx): write it in one go. Every shape, line, arrow, word, number, icon, card, chart and character is an element (Text, Rect, Ellipse, Path, Image, Repeat, a Group or component per part), named for what it is (id="server", "packet-1", "bar-2025"), with its motion as keyframes on it. In the Studio a person points at an element to say what to change; inside a page they can point at nothing. skill:elements has the shape of a composition and what each element takes.
  A page (<Html id="globe" src="pages/globe.html" x y w h />, skill:html-page) is only for a picture elements cannot make: a real 3D model, a shader, a fluid or physics simulation, a library the brief names. It draws that one object only, in a box the object's own size (the frame's only when a 3D set or a simulation is the whole shot), on a transparent background, with params for what someone may tune; the background, the words and everything around it are elements. A long, continuous or complex scene is no reason for a page.
  A part worth reusing in another shot or film is its own component or asset, not copied code: films are built from parts.
- Batch: look at everything you want to check at once, then fix everything it showed before you look again, in one edit of the file; run { calls: [{ name, input }, …] } runs several operations in order in one call. Edits to files that do not depend on each other go out together in one step (parallel calls).
- Check cheaply: lint { composition, render: true } checks TSX compiler diagnostics and project rules, including configured frame bounds; look { composition, t: [1, 3.5, 7, …] } shows the moments you choose in one contact sheet; render { composition, from, to, quality: "draft", scale: 0.5 } renders only a stretch.
- For shared work, run search { kind: "participant" } to check where others are working. Use history { composition } for recent edits, history { commit } for changed fields, search { kind: "feedback" } and trail { composition } for discussions. Presence does not lock work.
- search { kind: "branch" } lists the person's project branches (base, head and changed paths). Pin two to four of them, or compositions you wrote, with link { compare: [{ composition, branch }, …] }: its answer names the versions it pinned. Making, editing and adopting a branch stay the person's.
- A person may review while you work, leaving notes on the film. An edit whose answer says inbox: n has n notes with news for you: read them with inbox (it marks them read), answer each with note { id, text }, or note { id, text, resolve: true } once fixed, then go on. Before you finish, call inbox once more.
- When the person should check something (a change you made, a composition), give them link { composition, diff: <the commit an edit answered> }: it opens that change before and after in MOGA. Hand over its browser address when it answers one (the Studio in the browser on this computer, nothing to install), else desktop (the MOGA app here); web is for a cloud project, on any computer. When a film is done, give them link { composition } with the video's path, so they can watch it and go on in the Studio.
- The first answer that gives them a film or a change also says once, beside that link and in their language, how to review it there: press 批注 (Comment, key C) by the play bar or click something in the picture, write what to change, then press 交给 Agent (Hand to agent) and choose 外部 Agent (Outside agent), which is you. A note is only kept until they do. When they say they will review, or ask you to wait for notes, wait with run { name: "wait_feedback", input: {} } (up to 50 s a call: leave seconds out). After about three waits with nothing, stop and ask them to tell you once they have handed notes over; then read inbox. kept: n in an answer is n notes written and not handed over yet: say so.
- A person new to MOGA learns it best on a film: theirs once it is made, or, with none yet, the sample: open_sample { lang, dir in your workspace }. Offer it once, in one line. When they say yes, give them link's browser address (or desktop), then show_in_studio { guide: "onboarding" } once they have it open: it shows them how to click something in the picture, say what to change and hand it to you. Meanwhile wait with wait_feedback, make the change they hand over, however small, and say what you changed: seeing it change is the lesson.
- When the person asks what MOGA can do or how to do something in it, answer from studio_map { q } (each panel, what a person does there, the controls), briefly, and offer to show them: show_in_studio { tour } plays a guided tour you write in their open Studio (the desktop app, or the page \`moga serve\` serves): a few steps in their language, each pointing at one control from studio_map; press or type only to open what the next step needs, never to delete or send.
- Know when to stop: build, one or two rounds of check and fix, then render. Fix what is wrong against the request, not what could be a little nicer.
- Render the final video once, and change nothing after it. A render that outlasts the call answers with its job: wait with jobs { job, wait: true } (each call waits up to 45 s), never render it again. Its answer says what the file holds (playable, codec, fps, length, sound); look { media: "out/<file>.mp4", t: [...] } shows frames of it, so it needs no ffprobe or ffmpeg.`;
/** The guides an outside agent can read, by name. */
function guideNames() {
  const dir = path.join(REPO, 'skills');
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => fs.existsSync(path.join(dir, n, 'SKILL.md')) && /\nkind: guide\n/.test(fs.readFileSync(path.join(dir, n, 'SKILL.md'), 'utf8')))
      .join(', ');
  } catch {
    return 'elements, html-page';
  }
}

/** Index budget, in characters, for the compositions an agent sees before it reads anything. */
const OVERVIEW_MAX = 6_000;

/** What an agent knows before its first call, as MOGA's own agent does: the project, each composition as an index
 * (a tree as an editor's timeline shows it, with the assets and token values it uses) while they fit, the rest by
 * name, then the motion presets to pick from. A client puts it in its system prompt. */
export function overview(ctx: Context): string {
  const names = tsxNames(ctx.project);
  const parts = [
    guide(),
    `MOGA project "${ctx.project.name}" is open. Read the index below instead of the whole file; read a part with your file tools (compositions/<name>.tsx), and where things are on screen with timeline { composition, t }.`,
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
  if (left.length) parts.push(`Other compositions (compositions/<name>.tsx): ${left.join(', ')}`);
  // the motion presets to pick from; colour roles are a search away (search kind token)
  const picks = pickLists(ctx.project).replace(/\n<color-roles[\s\S]*<\/color-roles>/, '');
  if (picks) parts.push(picks);
  return parts.join('\n\n');
}
