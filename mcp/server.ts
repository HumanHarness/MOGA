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
import { findProject, REPO } from '../ops/project.ts';
import * as projects from '../ops/projects.ts';
import { logError, type LoggedError } from '../core/log.ts';
import { AGENT_OPS, CORE, LOAD, OUTSIDE_OPS, RUN, catalog, notForAgents } from '../agent/toolset.ts';
import { MODE_TOOLS, modeFunction, modeOf } from '../agent/modes.ts';
import type { Operation } from '../ops/registry.ts';
import { compositionNow, pickLists } from '../agent/composition-index.ts';
import { compositionNames } from '../ops/tsx-list.ts';
import { compactEdit } from './compact.ts';
import { unreadCount } from '../ops/inbox.ts';
import { commitsAfter, exclusive, head, settleLocked } from '../ops/history.ts';
import type { Doc } from '../core/types.ts';

type Content = { type: 'text'; text: string } | { type: 'image'; mimeType: string; data: string };

/** An outside agent's own tools: CORE, and what making a film takes besides its own file tools, so a first film needs
 * no load_tools. It changes a composition as its file (compositions/<name>.tsx, a new file a new composition), and
 * lint answers what does not compile (issue #1905). */
export const MCP_CORE = [...CORE, 'timeline', 'element_params', 'note', 'render', 'jobs', 'link'];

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

export function createMcpServer(start: Context | null, options: { by?: Context['by']; lintAtEnd?: boolean; fixedProject?: boolean } = {}) {
  const { by, lintAtEnd, fixedProject } = options;
  const all = !!by || ALL_TOOLS;
  let ctx = start;
  // this connection: its commits form one batch to review, named after the program that connected
  const session = 's' + Math.random().toString(36).slice(2, 10);
  const use = async (dir: string) => {
    if (ctx && path.resolve(dir) === ctx.project.dir) return ctx;
    // a project an outside agent opens is converted to TSX; a chat's own tool server leaves that to moga serve
    const next: Context = { ...createContext(dir, { opened: !by }), ...(by ? { by } : {}), ...(lintAtEnd ? { lintAtEnd } : {}) };
    await ctx?.renderer.close();
    ctx = next;
    return ctx;
  };
  const server = new Server(
    { name: 'moga', version: '0.1.0' },
    { capabilities: { tools: {} }, ...(by ? {} : { instructions: start ? overview(start) : guide() }) },
  );
  // a conversation in a mode (compose, edit), answered by Claude Code or Codex: its few tools, as the api engines send them
  const mode = (() => {
    try {
      return by && start ? modeOf(start.chats.get(by.chat).mode) : undefined;
    } catch {
      return undefined;
    }
  })();
  // an agent gets the operations pinned for agents (agent/tools.json); one connected from outside also picks its project
  // and follows its jobs, while one answering in a MOGA conversation (by) works on that conversation's project
  const allowed = (name: string) => AGENT_OPS.has(name) || (!by && OUTSIDE_OPS.has(name));
  const offered = registry.operations.filter((o) => !(fixedProject && SWITCHES.has(o.name)) && allowed(o.name));
  const tool = (o: Operation) => ({ name: o.name, description: o.description, inputSchema: o.input, annotations: annotations(o) });
  // MOGA's own agents (by) choose their tools from the whole list themselves
  const modeTools = mode
    ? offered
        .filter((o) => MODE_TOOLS.includes(o.name))
        .map((o) => {
          const f = modeFunction(o.name);
          return f ? { name: o.name, description: f.description, inputSchema: f.parameters, annotations: annotations(o) } : tool(o);
        })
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
    description: `Call any operation in ${LOAD}'s list by name with its input. When you know its input (e.g. remove { kind, id }, undo {}) call it directly; otherwise read its schema with ${LOAD} first (a wrong input answers with the schema). Steps that follow one another (make a composition, add a code element, add a sound, lint) go in one call as calls: [{ name, input }, …]: any operations, the listed tools too, run in order and stop at the first that fails.`,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        input: { type: 'object' },
        calls: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, input: { type: 'object' } } },
          description: 'Instead of name and input: several operations, run in order',
        },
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
    const r = (args ?? {}) as { name?: string; input?: unknown; calls?: { name?: string; input?: unknown }[] };
    if (name === RUN && Array.isArray(r.calls)) {
      // a batch: each step answers in turn; the first that fails ends it and says what did not run
      const content: Content[] = [];
      for (const [k, c] of r.calls.entries()) {
        const step = String(c?.name ?? '');
        const one = await call(step, unwrap(c?.input, OPS[step]) ?? {}, k === 0 ? req.params._meta?.progressToken : undefined, extra, true);
        const [first, ...more] = one.content;
        const head = `${k + 1}/${r.calls.length} ${step}: `;
        content.push(first.type === 'text' ? { type: 'text', text: head + first.text } : first, ...more);
        if (one.isError) {
          if (k < r.calls.length - 1)
            content.push({
              type: 'text',
              text: `stopped: ${r.calls
                .slice(k + 1)
                .map((x) => x?.name)
                .join(', ')} did not run`,
            });
          return { isError: true, content };
        }
      }
      return { content };
    }
    if (name === RUN) {
      if (!r.name || r.name === RUN || r.name === LOAD)
        return {
          isError: true,
          content: [{ type: 'text', text: `${RUN} takes { name, input } or { calls: [{ name, input }, …] }: operations from ${LOAD}'s list` }],
        };
      return call(r.name, unwrap(r.input, OPS[r.name]) ?? {}, req.params._meta?.progressToken, extra, true);
    }
    return call(name, unwrap(args, OPS[name]) ?? {}, req.params._meta?.progressToken, extra, false);
  });
  /** One operation's answer as MCP sends it. via: called through run, so a wrong input answers with its schema. */
  const call = async (
    name: string,
    args: Record<string, unknown>,
    token: string | number | undefined,
    extra: Parameters<typeof progressOf>[1] & { signal: AbortSignal },
    via: boolean,
  ): Promise<{ isError?: boolean; content: Content[] }> => {
    try {
      if (name === LOAD) {
        const names = ((args as { names?: unknown })?.names as string[] | undefined) ?? [];
        const text = names
          .map((n) => {
            const o = offered.find((x) => x.name === n);
            return o ? `${o.name}: ${o.description}\ninput: ${JSON.stringify(o.input)}` : n in OPS ? notForAgents(n) : `no such operation: ${n}`;
          })
          .join('\n\n');
        return { content: [{ type: 'text', text }] };
      }
      if (fixedProject && (name === 'use_project' || SWITCHES.has(name))) throw new Error('This MCP address belongs to the open desktop project.');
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
                  compositions: compositionNames(ctx.project),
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
            { type: 'text', text: JSON.stringify({ ...entry, compositions: compositionNames(c.project) }) },
            { type: 'text', text: overview(c) },
          ],
        };
      }
      if (mode && !MODE_TOOLS.includes(name)) throw new Error(`this conversation (${mode}) has only ${MODE_TOOLS.join(', ')}`);
      if (name in OPS && !allowed(name)) throw new Error(notForAgents(name));
      if (!ctx && !ANY_PROJECT.has(name)) throw new Error('no project picked yet: search kind project then use_project, or new_project to make one');
      // the project operations read no project of their own
      // an edit answers with what changed (compactEdit): the composition as it was before it
      const edits = !!OPS[name]?.mutates && !!ctx;
      const named = edits ? (((args as Record<string, unknown>)?.composition ?? (args as Record<string, unknown>)?.name) as string | undefined) : undefined;
      // an outside agent edits a composition with its own file tools: what it changed since its last call is its own
      // commit, in its session's batch for review, before this call runs, and the answer names it so a reply can cite
      // it (a MOGA conversation's turn settles its files at its end instead)
      const client = server.getClientVersion()?.name;
      const settled = !by && ctx ? await settleLocked(ctx.project, { kind: 'agent', surface: 'mcp', session, ...(client ? { client } : {}) }) : null;
      // read under the project's lock, as the change's own reads are: another process (an assignment's MCP server) may
      // be half way through writing it
      const project = edits ? ctx?.project : undefined;
      const before =
        project && typeof named === 'string' && project.list('compositions').includes(named)
          ? await exclusive(project, () => structuredClone(project.get('compositions', named) as Doc))
          : undefined;
      // the history's last version before it, so the answer can name the versions this call made (a reply cites them)
      const was = project ? (head(project)?.id ?? null) : undefined;
      const called: Context = {
        ...(ctx ?? ({} as Context)),
        surface: 'mcp',
        session,
        signal: extra.signal,
        ...progressOf(token, extra),
        ...(server.getClientVersion()?.name ? { client: server.getClientVersion()!.name } : {}),
      };
      const raw = await registry.run(name, args || {}, called);
      const made =
        project && was !== undefined
          ? commitsAfter(project, was)
              .filter((c) => c.author.session === session)
              .map((c) => c.id)
          : [];
      const result = edits
        ? compactEdit(raw, named, before, settled ? [settled.id, ...made] : made)
        : settled && raw && typeof raw === 'object' && !Array.isArray(raw)
          ? { ...raw, commit: settled.id }
          : raw;
      // a person reviewing while the agent edits: each edit, and the first call after it changed a file, says how many
      // notes have news for it (ops/inbox.ts)
      if ((edits || settled) && result && typeof result === 'object' && !Array.isArray(result)) {
        const n = unreadCount(called);
        if (n) (result as Record<string, unknown>).inbox = n;
      }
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
  return { server, current: () => ctx };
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
 * short; the details are in the guides (skills/<name>/SKILL.md), read on demand with lookup. MOGA's own agent has its
 * own system prompt (agent/chat.ts). */
export const guide = (guides = guideNames()) => `How to work with MOGA, in few calls:
- Plan the film first (shots with times, exact words, look), then build it in a few large calls, not many small ones. An empty project has nothing to search: do not list templates, tokens or examples there. Read a guide only for its details, all you need in one call: lookup { ref: ["skill:elements", "skill:explainer"] }. Guides: ${guides}.
- For TSX cuts use camera_rig {composition, at, cuts: true} for the camera filming then (active), the gaps and effective [start,end) frames; add camera to inspect one Camera even while another films. For a moving Camera key position with [{at,value:[x,y,z]}] and write orient="path" with no target; to aim, write target={[x,y,z]} with no orient; with neither it turns by its own rotation. Inspect world.forward at turns.
- To orbit a subject, write a <Null id="rig"> at its centre and a <Camera parent="rig"> beside it with local x/y zero and z equal to its lens in pixels, then key rotateY on the Null. Check camera_rig at a few times and look at the frames. Link to the keyed property with link.
- For shared TSX controls, write a <Null id="rig" controls={{"turn":{"type":"number","default":8,"min":-60,"max":60}}} /> before the elements it drives, and drive an attribute with an expression: yaw={t => prop("rig","turn")}, or several inputs: prop("rig","turn") + prop("rig","bias"). element_params shows what drives what. Use link to cite the edited attribute.
- For TSX mappings, inspect element_params.drivers, then element_params with proposeMapping {attr, driver, driverAttr, curve}: its value is the attribute's new text and expected the text it replaces; write it into the file. Keep existing keys. Use link {composition, element, attr, t}, link {composition, diff} or link {compare, t} with 2–4 saved versions to return a desktop or web URL. Give explicit versions for chat replay.
- A composition is a TSX file, compositions/<name>.tsx: change it with your own file tools, every change in one edit, the ids kept; a new file is a new composition (<Composition id width height fps duration background>, even width and height, fps 1 to 120). lint { composition } answers what the compiler refuses in it: call it after each write.
- Conventions every tool keeps: times are seconds (2.5), frames ("80f") or beats ("4b"), snapped to whole frames; an element's keyframes and a component's t count from the element's start. x, y are pixels of the parent from its top-left corner (y down), placing the element's centre; rotate is clockwise degrees, opacity 0 to 1. Colours are sRGB (#hex) or tokens ({md.sys.color.primary}) resolved for the theme shown, light or dark. Each edit is one version in the history: undo takes it back, and look { composition, t, against: "<its commit>^" } shows it before and after.
- Two ways to build; mix them as the film needs:
  1. Elements: a composition is a TSX file (compositions/<name>.tsx): write it in one go with every element (Text, Rect, Image, a component, a group or an imported composition per shot), motion written as keyframes on the attributes. Each stays selectable and editable in the Studio. skill:elements has the shape of a composition and what each element takes.
  2. One code element for a complex, continuous timeline: write the whole scene as one page whose window.seek = (t) => { … } draws time t (canvas, SVG, DOM or three.js), save it as an .html file in the project and place it over the frame with <Html id="scene" src="scene.html" x y w h /> in the composition. To change it, edit the page. It is the quickest to write and needs no components.
  Every project you make opens in the Studio later, where a person selects and changes elements, so either way: put words people may change or translate in text elements over a code element where you can; declare the values someone may want to tune (a colour, a speed, where the key object sits) as params, which become knobs in the Studio (suggested, not required); and when a part of a code scene is worth reusing (in another shot or another film), make it its own component or asset rather than copying its code, so films are built from parts like building blocks.
- Batch: look at everything you want to check at once, then fix everything it showed before you look again, in one edit of the file; run { calls: [{ name, input }, …] } runs several operations in order in one call. Edits to files that do not depend on each other go out together in one step (parallel calls).
- Check cheaply: lint once after building (overlap, overflow, small text, contrast); look { composition, t: [1, 3.5, 7, …] } shows the moments you choose in one contact sheet; render { composition, from, to, quality: "draft", scale: 0.5 } renders only a stretch.
- For shared work, run presence {} to check where others are working. Use history { composition } for recent edits, history { commit } for changed fields, search { kind: "note" } and trail { composition } for discussions. Presence does not lock work.
- A person may review while you work, leaving notes on the film. An edit whose answer says inbox: n has n notes with news for you: read them with inbox (it marks them read), answer each with note { id, text }, or note { id, text, resolve: true } once fixed, then go on. Before you finish, call inbox once more.
- When the person should check something (a change you made, a composition), give them link { composition, diff: <the commit an edit answered> }: it opens that change before and after in MOGA, in the app on this computer (desktop) or in the browser (web, for a cloud project).
- Know when to stop: build, one or two rounds of check and fix, then render. Fix what is wrong (overlaps, cut-off or unreadable words, a missing beat of the brief), not what could be a little nicer.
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
    return 'brief, elements, explainer, promo, sound';
  }
}

/** Index budget, in characters, for the compositions an agent sees before it reads anything. */
const OVERVIEW_MAX = 6_000;

/** What an agent knows before its first call, as MOGA's own agent does: the project, each composition as an index
 * (a tree as an editor's timeline shows it, with the assets and token values it uses) while they fit, the rest by
 * name, then the motion presets to pick from. A client puts it in its system prompt. */
export function overview(ctx: Context): string {
  const names = compositionNames(ctx.project);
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

/** The project a server starts on: the one named, the one it runs in, else the one opened last (or none yet). */
function startDir(projectDir?: string): string | null {
  if (projectDir) return projectDir;
  return findProject() ?? projects.listProjects().find((p) => !p.missing)?.dir ?? null;
}

export async function serveStdio(projectDir?: string, by?: Context['by'], lintAtEnd = false) {
  const dir = startDir(projectDir);
  const start: Context | null = dir ? { ...createContext(dir, { opened: !by }), ...(by ? { by } : {}), ...(lintAtEnd ? { lintAtEnd } : {}) } : null;
  const { server, current } = createMcpServer(start, { by, lintAtEnd });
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
