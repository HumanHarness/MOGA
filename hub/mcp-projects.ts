// The Hub's signed-in MCP server (docs/decisions/sync.md#remote-mcp): an agent in Claude, ChatGPT or any MCP client,
// signed in as a person with OAuth (oauth.ts), reads that person's cloud projects as their rooms have them now, and
// their media as the rooms and R2 keep it. Streamable HTTP, stateless as /mcp is: each POST is one JSON-RPC message
// answered with JSON. The anonymous tools of /mcp (mcp.ts) come along, so one connector does both.
//   claude mcp add --transport http moga https://hub.trymoga.app/mcp/projects
//
// Reads need no copy of the project: the room's documents (Room /view) and its record (room-meta.ts) are the project
// as every copy has it. Every read checks the record is live and that the person may act for its owner (who.ts may),
// as a copy joining the room does. An edit is MOGA's own, on a computer that runs it as one more copy in the room:
// edit_with_moga says how.
import { cors, type Env, type Who } from './base.ts';
import { call as hubCall, TOOLS as HUB_TOOLS, VERSIONS, type Route } from './mcp.ts';
import { challenge, MCP_PROJECTS } from './oauth.ts';
import { liveMeta } from './room-meta.ts';
import { may, whoIs } from './who.ts';
import { isBytes, type Files } from '../core/sync-patch.ts';

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };

const PROJECT_ARG = { type: 'string', description: "The cloud project's id, from list_projects." };
const read = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

export const PROJECT_TOOLS = [
  {
    name: 'list_projects',
    title: 'List my cloud projects',
    description:
      "The person's MOGA cloud projects and their organizations': each with its id, name, whose space it is in and when it last changed. Start here; the other tools take a project's id.",
    inputSchema: { type: 'object', properties: {} },
    annotations: read('List my cloud projects'),
  },
  {
    name: 'open_project',
    title: 'Open a cloud project',
    description:
      'What a cloud project holds now, as every open copy of it has it: its compositions (each with its size, length and how many elements), its assets, its media files (with whether their bytes are in the cloud) and every other file, with the revision it is at. Read a file with read_file.',
    inputSchema: { type: 'object', properties: { project: PROJECT_ARG }, required: ['project'] },
    annotations: read('Open a cloud project'),
  },
  {
    name: 'read_file',
    title: 'Read a file of a cloud project',
    description:
      "One file of a cloud project as its room has it now: a composition (compositions/<name>.json), an asset, moga.json, the media index (library/media.json), a component's source, a chat. A media file's bytes are not sent: list_media says what each is.",
    inputSchema: {
      type: 'object',
      properties: { project: PROJECT_ARG, path: { type: 'string', description: 'The path inside the project, as open_project lists it.' } },
      required: ['project', 'path'],
    },
    annotations: read('Read a file of a cloud project'),
  },
  {
    name: 'list_media',
    title: "List a cloud project's media",
    description:
      'The video, pictures and sound a cloud project uses, by id (an element names one as media:<id>): its path, size, what a person said about it (use, loop, tempo, credit), its description when someone looked at it, and where its bytes are: in the cloud, still uploading from a device, or only on a device (and why).',
    inputSchema: { type: 'object', properties: { project: PROJECT_ARG }, required: ['project'] },
    annotations: read("List a cloud project's media"),
  },
  {
    name: 'edit_with_moga',
    title: 'Edit a cloud project with MOGA',
    description:
      'How to edit, check and render a cloud project: MOGA runs as an MCP server on a computer (this one, a cloud sandbox, Claude Code, Codex) and joins the project as one more copy, so every edit shows on every device at once. Answers the commands for that, for this project. Call it when the person wants a change made, not only looked at.',
    inputSchema: { type: 'object', properties: { project: PROJECT_ARG }, required: ['project'] },
    annotations: read('Edit a cloud project with MOGA'),
  },
] as const;

const TOOLS = [...PROJECT_TOOLS, ...HUB_TOOLS.map((t) => ({ ...t, annotations: { ...t.annotations, destructiveHint: false } }))];

const reply = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const error = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });
const data = (v: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }], structuredContent: v });

const INSTRUCTIONS = `MOGA makes motion videos that people and agents edit as data. This server reaches the person's cloud projects: each is one document that every open copy of it (the MOGA app, a browser, an agent) edits at once.
Start with list_projects, then open_project for what a project holds and read_file for a composition or any document. list_media says what each media file is and whether its bytes are in the cloud. These tools read; to change a project, call edit_with_moga for how to run MOGA itself on a computer. search_components, get_component, search_media and get_tokens search MOGA Hub's public components and media.`;

/** A project the person may read, as its room has it now; a string says why not. */
async function project(env: Env, who: Who, id: unknown): Promise<{ id: string; name: string; owner: string; rev: number; files: Files } | string> {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return 'project: a cloud project id, from list_projects';
  const meta = await liveMeta(env, id);
  // one that is not theirs reads as one that does not exist, as the Hub's routes answer 404
  if (!meta || !may(who, meta.owner)) return `no cloud project ${id} of yours`;
  const r = await env.ROOMS!.get(env.ROOMS!.idFromName(id)).fetch(new Request('https://room/view'));
  if (!r.ok) return `the project's room did not answer (${r.status}); try again`;
  const v = (await r.json()) as { rev: number; files: Files };
  return { id, name: meta.name, owner: meta.owner, rev: v.rev, files: v.files ?? {} };
}

const jsonOf = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const sizeOf = (v: unknown) =>
  isBytes(v) ? (v as { $bytes: { size: number } }).$bytes.size : typeof v === 'string' ? v.length : JSON.stringify(v ?? null).length;

/** Where each media file's bytes are: in the cloud (the room names them), still on their way, or only on a device. */
function mediaOf(files: Files) {
  const index = (jsonOf(files['library/media.json']) ?? {}) as Record<
    string,
    { path?: string; bytes?: number; info?: unknown; from?: unknown; upload?: { device?: string; state?: string; need?: number } }
  >;
  const described = (jsonOf(files['descriptions.json']) ?? {}) as Record<string, { text?: string; tags?: string[] }>;
  return Object.entries(index).map(([id, e]) => {
    const at = e.path ? files[e.path] : undefined;
    const bytes = isBytes(at)
      ? 'in the cloud'
      : e.upload?.state === 'over-quota'
        ? `only on ${e.upload.device ?? 'another device'}: the space is full (${Math.ceil((e.upload.need ?? 0) / 1e6)} MB more needed)`
        : e.upload?.state === 'kept'
          ? `only on ${e.upload.device ?? 'another device'}: kept off the cloud`
          : e.path && !e.path.startsWith('/')
            ? 'on its way to the cloud from the device that added it'
            : 'linked from a folder on one computer';
    const d = described[`media:${id}`];
    return {
      id,
      ref: `media:${id}`,
      path: e.path,
      size: e.bytes,
      ...(e.info ? { info: e.info } : {}),
      ...(e.from ? { from: e.from } : {}),
      ...(d?.text ? { description: d.text, ...(d.tags?.length ? { tags: d.tags } : {}) } : {}),
      bytes,
    };
  });
}

async function call(env: Env, who: Who, token: string, name: string, a: Record<string, unknown>, route: Route, origin: string) {
  if (name === 'list_projects') {
    const r = await route('/v1/me/projects?space=all', { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) return text(`MOGA Hub answered ${r.status}: ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? ''}`, true);
    const b = (await r.json()) as { projects: { id: string; name: string; space?: string; updated?: string }[] };
    if (!b.projects.length) return text('No cloud projects yet. A project goes to the cloud from the MOGA app (live sync).');
    return data({
      // an organization's project says which organization (its id: the person's organizations know it by)
      projects: b.projects.map((p) => ({ id: p.id, name: p.name, space: p.space === who.id ? 'yours' : p.space, updated: p.updated })),
    });
  }
  if (name === 'edit_with_moga') {
    const p = await project(env, who, a.project);
    if (typeof p === 'string') return text(p, true);
    return text(`To edit "${p.name}" (${p.id}), run MOGA where you have a shell (Node 22 or later), as an MCP server:

  claude mcp add moga -- npx -y moga-studio mcp        (Claude Code)
  codex mcp add moga -- npx -y moga-studio mcp         (Codex)
  or any MCP client: command npx, args [-y, moga-studio, mcp]

Then, with its tools:
  1. hub_sign_in, and have the person confirm the code it shows (then hub_sign_in_check)
  2. cloud_open { id: "${p.id}" }: the project, joined to its room, so each edit reaches every open copy at once
  3. edit with its operations (edit_elements, set_param, …), check with lint and look, render once at the end

With no shell here, tell the person: open the project in the MOGA app or at app.trymoga.app and ask its Agent, or connect MOGA to Claude Code, Codex or a cloud thread that has a computer.${
      origin !== 'https://hub.trymoga.app' ? `\n\nThis Hub is ${origin}: set MOGA_HUB_URL=${origin} in the server's environment.` : ''
    }`);
  }
  if (name === 'open_project' || name === 'read_file' || name === 'list_media') {
    const p = await project(env, who, a.project);
    if (typeof p === 'string') return text(p, true);
    if (name === 'list_media') return data({ project: p.id, rev: p.rev, media: mediaOf(p.files) });
    if (name === 'read_file') {
      const path = String(a.path ?? '').replace(/^\.?\//, '');
      if (!(path in p.files)) return text(`${path}: no such file in ${p.name}; open_project lists them`, true);
      const v = p.files[path];
      if (isBytes(v)) return text(`${path} is a media file (${sizeOf(v)} bytes); list_media says what it is`);
      return text(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
    }
    const paths = Object.keys(p.files).sort();
    const compositions = paths
      .filter((f) => /^compositions\/[^/]+\.json$/.test(f))
      .map((f) => {
        const c = jsonOf(p.files[f]);
        const meta = jsonOf(c?.meta) ?? {};
        const elements = Array.isArray(c?.elements) ? c.elements.length : Array.isArray(c?.layers) ? c.layers.length : undefined;
        return {
          name: f.slice('compositions/'.length, -'.json'.length),
          path: f,
          ...(meta.duration !== undefined ? { duration: meta.duration } : {}),
          ...(meta.width !== undefined ? { width: meta.width, height: meta.height } : {}),
          ...(meta.fps !== undefined ? { fps: meta.fps } : {}),
          ...(elements !== undefined ? { elements } : {}),
        };
      });
    const media = mediaOf(p.files);
    const mediaPaths = new Set(media.map((m) => m.path));
    return data({
      project: p.id,
      name: p.name,
      rev: p.rev,
      compositions,
      assets: paths.filter((f) => /^assets\/.+\.json$/.test(f)),
      media: media.map(({ id, path, size, bytes }) => ({ id, path, size, bytes })),
      files: paths
        .filter((f) => !/^compositions\/[^/]+\.json$/.test(f) && !f.startsWith('assets/') && !mediaPaths.has(f))
        .map((f) => ({ path: f, size: sizeOf(p.files[f]) })),
    });
  }
  return hubCall(name, a, route, origin);
}

/** POST /mcp/projects: the signed-in server; null for any other path. A request with no valid session answers 401 with
 * where to sign in (oauth.ts challenge), which starts the client's OAuth. */
export async function projectsMcpRoute(req: Request, u: URL, env: Env, route: Route): Promise<Response | null> {
  if (u.pathname !== MCP_PROJECTS) return null;
  const headers = { 'content-type': 'application/json', ...cors };
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const who = token ? await whoIs(req, env) : null;
  if (!who || who.admin) return challenge(u.origin, token ? 'this sign-in has ended; sign in to MOGA again' : 'sign in to MOGA');
  if (req.method !== 'POST')
    return new Response(JSON.stringify(error(null, -32000, `POST JSON-RPC messages to ${MCP_PROJECTS}; this server keeps no stream`)), {
      status: 405,
      headers: { ...headers, allow: 'POST' },
    });
  let msg: Rpc;
  try {
    msg = (await req.json()) as Rpc;
  } catch {
    return new Response(JSON.stringify(error(null, -32700, 'not JSON')), { status: 400, headers });
  }
  if (Array.isArray(msg) || msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string')
    return new Response(JSON.stringify(error(null, -32600, 'one JSON-RPC 2.0 message per request')), { status: 400, headers });
  if (msg.id === undefined) return new Response(null, { status: 202, headers: cors });
  const p = msg.params ?? {};
  let out: unknown;
  switch (msg.method) {
    case 'initialize': {
      const asked = String(p.protocolVersion ?? '');
      out = reply(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'moga', title: 'MOGA', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
      break;
    }
    case 'ping':
      out = reply(msg.id, {});
      break;
    case 'tools/list':
      out = reply(msg.id, { tools: TOOLS });
      break;
    case 'tools/call': {
      const name = String(p.name);
      const args = (p.arguments as Record<string, unknown>) ?? {};
      const r = TOOLS.some((t) => t.name === name) ? await call(env, who, token, name, args, route, u.origin).catch((e: Error) => text(e.message, true)) : null;
      out = r ? reply(msg.id, r) : error(msg.id, -32602, `no tool ${name}`);
      break;
    }
    default:
      out = error(msg.id, -32601, `no method ${msg.method}`);
  }
  return new Response(JSON.stringify(out), { headers });
}
