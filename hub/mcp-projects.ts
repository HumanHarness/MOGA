// The Hub's signed-in MCP server (docs/decisions/sync.md#remote-mcp): an agent in Claude, ChatGPT or any MCP client,
// signed in as a person with OAuth (oauth.ts), reads that person's cloud projects as their rooms have them now, and
// their media as the rooms and R2 keep it. Streamable HTTP, stateless as /mcp is: each POST is one JSON-RPC message
// answered with JSON. The anonymous tools of /mcp (mcp.ts) come along, so one connector does both.
//   claude mcp add --transport http moga https://hub.trymoga.app/mcp/projects
//
// Reads need no copy of the project: the room's documents (Room /view) and its record (room-meta.ts) are the project
// as every copy has it. Every read checks the record is live and that the person may act for its owner (who.ts may),
// as a copy joining the room does.
//
// Edits are MOGA's own operations, the ones `moga mcp` gives an agent on a computer, by the same names and JSON Schemas
// with the project's id added: the engine (engine.ts, engine/run.ts) runs one on the files the room holds now, and what it
// changed goes to the room (Room POST /apply) as one more copy's change, which every open copy sees at once.
// create_project makes a cloud project as new_project makes one. What needs a machine (a render, a frame to look at, a
// download) is MOGA's in the browser or the app: open_in_moga gives the link, which also opens in the browser built
// into Claude's or ChatGPT's desktop app.
import { cors, type Env, type Who } from './base.ts';
import { call as hubCall, TOOLS as HUB_TOOLS, VERSIONS, type Route } from './mcp.ts';
import { challenge, MCP_CHATGPT, MCP_PROJECTS } from './oauth.ts';
import { liveMeta } from './room-meta.ts';
import { may, whoIs } from './who.ts';
import { FORMAT, projectFormat } from '../core/format-version.ts';
import { placeLinks, WEB_APP } from '../core/place-link.ts';
import { diffFiles, formatFile, isBytes, type Change, type Files, type Origin } from '../core/sync-patch.ts';
import { isTree, printTree } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import { loadEngine } from './engine.ts';
import type { Applies } from './room-apply.ts';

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
      "One file of a cloud project as its room has it now: a composition (compositions/<name>.tsx, or .json in a project from before), an asset, moga.json, the media index (library/media.json), a component's source, a chat. A media file's bytes are not sent: list_media says what each is.",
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
      'The video, pictures and sound a cloud project uses, by id: its path (what a TSX composition writes as src), size, what a person said about it (use, loop, tempo, credit), its description when someone looked at it, and where its bytes are: in the cloud, still uploading from a device, or only on a device (and why).',
    inputSchema: { type: 'object', properties: { project: PROJECT_ARG }, required: ['project'] },
    annotations: read("List a cloud project's media"),
  },
  {
    name: 'open_in_moga',
    title: 'Open a cloud project in MOGA',
    description:
      "Links that open a cloud project in MOGA, for the person to edit it there: in the browser (any computer they sign in on, or the browser built into Claude's or ChatGPT's desktop app) or in the MOGA app, at a composition and a moment if given. MOGA's own Agent edits, checks and renders there, and every change reaches every open copy at once. Call it when the person wants a change made, not only looked at; give them the link.",
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_ARG,
        composition: { type: 'string', description: 'The composition to show in front, as open_project lists it.' },
        t: { type: 'number', description: 'Where the playhead stands, in seconds.' },
      },
      required: ['project'],
    },
    annotations: read('Open a cloud project in MOGA'),
  },
] as const;

const edit = (title: string, destructive = false) => ({
  title,
  readOnlyHint: false,
  destructiveHint: destructive,
  idempotentHint: false,
  openWorldHint: false,
});

/** The tools that make and change: create_project, the engine's core operations (each with project added), and
 * load_tools and run for the rest of them, as `moga mcp` offers them. */
export const EDIT_TOOLS = [
  {
    name: 'create_project',
    title: 'Create a cloud project',
    description:
      "Make a new MOGA cloud project in the person's space (or an organization's, by its id from list_projects): moga.json and its main composition `main` (1920×1080, 30 fps, 10 s, empty), as new_project makes one. Returns its id; the other tools take it as project. Give the person open_in_moga's web link to watch it as it is made.",
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80, description: 'Project name' },
        lang: { type: 'string', description: "The person's language: zh titles the main composition in Chinese, anything else in English. Default en." },
        space: { type: 'string', description: "An organization's id to keep it in (list_projects shows them); default the person's own space." },
      },
      required: ['name'],
    },
    annotations: edit('Create a cloud project'),
  },
  {
    name: 'load_tools',
    title: 'Load more MOGA operations',
    description:
      "The rest of MOGA's operations a cloud project takes here: with no names, their names; with names, each one's description and JSON Schema, to call with run.",
    inputSchema: { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } } },
    annotations: read('Load more MOGA operations'),
  },
  {
    name: 'run',
    title: 'Run a MOGA operation',
    description:
      "Run one of MOGA's operations (load_tools lists them) on a cloud project, with its input as load_tools gives its schema. What it changes reaches every open copy of the project at once.",
    inputSchema: {
      type: 'object',
      properties: { project: PROJECT_ARG, op: { type: 'string' }, input: { type: 'object' } },
      required: ['project', 'op'],
    },
    annotations: edit('Run a MOGA operation', true),
  },
];

const chatgptTitles: Record<string, string> = {
  get_composition: 'Read a composition',
  timeline: 'Inspect a composition at a time',
  trail: 'Read review threads and changes',
  new_composition: 'Create an empty composition',
  put_composition: 'Create or replace a composition',
  note: 'Add or resolve a review note',
  lookup: 'Read a project item by reference',
  search: 'Search a project',
  add_code: 'Add or replace a code element',
  lint: 'Check a composition or asset',
};

async function coreTools(chatgpt: boolean) {
  const e = await loadEngine();
  const names = chatgpt ? e.REMOTE_CORE.filter((n) => Object.hasOwn(chatgptTitles, n)) : e.REMOTE_CORE;
  return names.map((n) => {
    const o = e.describeOp(n);
    const title = chatgpt ? chatgptTitles[n]! : n.replace(/_/g, ' ');
    const label = chatgpt ? title : n;
    const input = o.input as { properties?: Record<string, unknown>; required?: string[] };
    return {
      name: n,
      title,
      description: o.description,
      inputSchema: { ...input, type: 'object', properties: { project: PROJECT_ARG, ...input.properties }, required: ['project', ...(input.required ?? [])] },
      annotations: o.mutates ? edit(label, chatgpt && ['put_composition', 'add_code'].includes(n)) : read(label),
    };
  });
}

const HUB = HUB_TOOLS.map((t) => ({ ...t, annotations: { ...t.annotations, destructiveHint: false } }));
// ChatGPT reviews each operation individually. Discovery and dispatch share this list.
const tools = async (chatgpt: boolean) => [
  ...PROJECT_TOOLS,
  ...EDIT_TOOLS.filter((t) => !chatgpt || t.name === 'create_project'),
  ...(await coreTools(chatgpt)),
  ...HUB,
];

/** The web app this Hub's people sign in to: UAT's own on UAT, so a link from it opens where they signed in. */
const appOf = (env: Env) => (env.MOGA_ENV === 'uat' ? 'https://uat-app.trymoga.app/' : WEB_APP);

const reply = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const error = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });
// MCP's structuredContent is an object: a list or a single value goes in one
const data = (v: unknown) => ({
  content: [{ type: 'text', text: JSON.stringify(v, null, 2) }],
  structuredContent: v && typeof v === 'object' && !Array.isArray(v) ? v : { result: v },
});

const INSTRUCTIONS = `MOGA makes motion videos that people and agents edit as data. This server reaches the person's cloud projects: each is one document that every open copy of it (the MOGA app, a browser, an agent) edits at once.
Start with list_projects, then open_project for what a project holds and read_file for a composition or any document. list_media says what each media file is and whether its bytes are in the cloud. create_project makes a project; a composition is a TSX file: read it with get_composition and write it back whole with put_composition, which answers what does not compile; the other operations (load_tools with run) change one as MOGA's own Agent does, and every open copy sees each change at once. To show it moving, render it or look at a frame, give the person open_in_moga's web link: it opens in any browser, the one built into Claude's or ChatGPT's desktop app included. search_components, get_component, search_media and get_tokens search MOGA Hub's public components and media.`;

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
          : e.upload?.state === 'locked'
            ? `only on ${e.upload.device ?? 'another device'}: end-to-end encrypted, it goes up once that device holds the key`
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
  if (name === 'open_in_moga') {
    const p = await project(env, who, a.project);
    if (typeof p === 'string') return text(p, true);
    const c = typeof a.composition === 'string' && a.composition ? a.composition : undefined;
    if (c && !(`compositions/${c}.tsx` in p.files) && !(`compositions/${c}.json` in p.files))
      return text(`${c}: no such composition in ${p.name}; open_project lists them`, true);
    // a project made by an agent here before it saved one (or by an older Hub) opens only once it has a save
    const saved = await firstSave(token, p.id, p.name, p.files, route);
    const t = typeof a.t === 'number' && Number.isFinite(a.t) && a.t >= 0 ? a.t : undefined;
    const links = placeLinks(
      { project: p.id, ...(c ? { tab: { kind: 'composition' as const, name: c } } : {}), ...(t !== undefined ? { t } : {}) },
      appOf(env),
    );
    return data({
      project: p.id,
      name: p.name,
      web: links.web,
      desktop: links.desktop,
      ...(saved ? { note: `MOGA may not open it yet: ${saved}` } : {}),
      how: `Give the person the web link: it opens "${p.name}" in MOGA in any browser, the one built into Claude's or ChatGPT's desktop app included, signed in as them; MOGA's Agent there edits, checks and renders it. The desktop link opens it in the MOGA app on their computer. An agent with a computer of its own can also work on it there with MOGA's MCP server (npx -y moga-studio mcp; hub_sign_in, then cloud_open { id: "${p.id}" }): live, every edit in every open copy at once, while the MOGA app runs on that computer (moga serve, which downloads every media file); without it, the copy is kept in step by saving and pulling, not live.`,
    });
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
      return text(typeof v === 'string' ? v : isTree(v) ? printTree(v) : JSON.stringify(v, null, 2));
    }
    const paths = Object.keys(p.files).sort();
    const compositions = await Promise.all(paths.filter((f) => COMPOSITION.test(f)).map((f) => compositionOf(f, p.files[f])));
    const media = mediaOf(p.files);
    const mediaPaths = new Set(media.map((m) => m.path));
    return data({
      project: p.id,
      name: p.name,
      rev: p.rev,
      compositions,
      assets: paths.filter((f) => /^assets\/.+\.json$/.test(f)),
      media: media.map(({ id, path, size, bytes }) => ({ id, path, size, bytes })),
      files: paths.filter((f) => !COMPOSITION.test(f) && !f.startsWith('assets/') && !mediaPaths.has(f)).map((f) => ({ path: f, size: sizeOf(p.files[f]) })),
    });
  }
  if (name === 'create_project') return create(env, who, token, a, route);
  if (name === 'load_tools') {
    const e = await loadEngine();
    const names = Array.isArray(a.names) ? a.names.map(String) : [];
    if (!names.length) return data({ operations: e.offered(), how: 'load_tools { names } for their schemas; run { project, op, input } to call one' });
    return data({ operations: names.map((n) => (e.runsHere(n) ? e.describeOp(n) : { name: n, error: 'not an operation that runs here' })) });
  }
  if (name === 'run') return operate(env, who, a.project, String(a.op ?? ''), a.input ?? {});
  if ((await loadEngine()).REMOTE_CORE.includes(name)) {
    const { project: id, ...input } = a;
    return operate(env, who, id, name, input);
  }
  return hubCall(name, a, route, origin);
}

const COMPOSITION = /^compositions\/([^/]+)\.(tsx|json)$/;

/** A composition of open_project's list: its size, length and how many elements it holds. A room holds a TSX file as its
 * tree, or as its text when no copy could read it into one. */
async function compositionOf(path: string, v: unknown) {
  const [, name, kind] = COMPOSITION.exec(path)!;
  const is = { name, path };
  if (kind === 'json') {
    const c = jsonOf(v);
    const { duration, width, height, fps } = jsonOf(c?.meta) ?? {};
    const elements = Array.isArray(c?.elements) ? c.elements.length : Array.isArray(c?.layers) ? c.layers.length : undefined;
    return defined({ ...is, duration, width, height: width === undefined ? undefined : height, fps, elements });
  }
  const tree = isTree(v) ? v : typeof v === 'string' ? (await loadEngine()).treeOf(v) : undefined;
  const root = tree?.root.find((e) => e.tag === 'Composition');
  const number = (attr: string) => {
    const value = root?.attrs[attr] === undefined ? undefined : valueOf(root.attrs[attr]);
    return value?.kind === 'number' ? value.n : undefined;
  };
  return defined({
    ...is,
    duration: number('duration'),
    width: number('width'),
    height: number('height'),
    fps: number('fps'),
    elements: root?.children.length,
  });
}
const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Where an edit made here came from, for the history of every other copy. */
const FROM = (op: string, input: unknown): Origin => ({
  device: { id: 'hub-mcp', name: 'MOGA MCP' },
  commits: [{ op, message: String((input as { message?: unknown })?.message ?? op).slice(0, 200), author: { kind: 'agent', name: 'MCP' } }],
});

/** Sends changes to a project's room, as the person; what the room said. */
async function applyTo(env: Env, who: Who, p: { id: string; rev: number; files: Files }, changes: Change[], from: Origin): Promise<Applies> {
  const r = await env.ROOMS!.get(env.ROOMS!.idFromName(p.id)).fetch(
    new Request('https://room/apply', {
      method: 'POST',
      body: JSON.stringify({ who, changes, from, made: { format: projectFormat(p.files), rev: p.rev } }),
      headers: { 'content-type': 'application/json' },
    }),
  );
  return r.ok ? ((await r.json()) as Applies) : { error: `the project's room answered ${r.status}` };
}

/** Runs one of MOGA's operations on a cloud project as its room has it now, and sends what it changed to the room. */
async function operate(env: Env, who: Who, id: unknown, op: string, input: unknown) {
  const p = await project(env, who, id);
  if (typeof p === 'string') return text(p, true);
  const e = await loadEngine();
  if (!e.runsHere(op))
    return text(
      `${op}: not an operation that runs here (load_tools lists them). A render or a look at a frame is MOGA's in the browser: open_in_moga gives the link.`,
      true,
    );
  const { result, changes } = await e.runOn(p.files, op, input, 'mcp');
  if (!changes.length) return data(result ?? { ok: true });
  const r = await applyTo(env, who, p, changes, FROM(op, input));
  if ('error' in r) return text(`${op} ran, but the project's room refused its change: ${r.error}`, true);
  return data({ ...(result && typeof result === 'object' && !Array.isArray(result) ? result : { result }), rev: r.rev });
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** A first save of a project that has none: MOGA opens a cloud project from its newest save and then joins its room
 * (ops/cloud.ts cloudOpen), so a project made here gets one of what its room holds, its documents sent as chunks and its
 * media named by the chunks the room already points at. A project that has a save keeps it: the room is newer anyway. */
async function firstSave(token: string, id: string, name: string, files: Files, route: Route): Promise<string | null> {
  const auth = { authorization: `Bearer ${token}` };
  const card = (await (await route(`/v1/projects/${id}`, { headers: auth })).json().catch(() => ({}))) as { latest?: string | null };
  if (card.latest) return null;
  const manifest: { format: 1; name: string; files: Record<string, { size: number; sha256: string; chunks: string[] }> } = { format: 1, name, files: {} };
  for (const [rel, v] of Object.entries(files)) {
    if (isBytes(v)) {
      const b = (v as { $bytes: { size: number; sha256: string; chunks: string[] } }).$bytes;
      manifest.files[rel] = { size: b.size, sha256: b.sha256, chunks: b.chunks };
      continue;
    }
    const bytes = new TextEncoder().encode(formatFile(rel, v));
    const sha = `sha256-${hex(await crypto.subtle.digest('SHA-256', bytes))}`;
    if (bytes.length) {
      const put = await route(`/v1/chunks/${sha}`, { method: 'PUT', headers: auth, body: bytes });
      if (!put.ok) return `its document ${rel} was not kept (${put.status})`;
    }
    manifest.files[rel] = { size: bytes.length, sha256: sha, chunks: bytes.length ? [sha] : [] };
  }
  const r = await route(`/v1/projects/${id}/snapshots`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ manifest, projectFiles: true, projectSources: true, reads: FORMAT, base: null }),
  });
  return r.ok ? null : `its first save was refused (${r.status}): ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? ''}`;
}

/** create_project: a cloud project made in the person's space (projects.ts), then its files as new_project makes them. */
async function create(env: Env, who: Who, token: string, a: Record<string, unknown>, route: Route) {
  const name = String(a.name ?? '').trim();
  const r = await route('/v1/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name, ...(typeof a.space === 'string' && a.space ? { space: a.space } : {}) }),
  });
  const b = (await r.json().catch(() => ({}))) as { id?: string; error?: string; max?: number };
  if (!r.ok || !b.id) return text(`MOGA Hub did not make the project (${r.status}): ${b.error ?? ''}`, true);
  const files = await (await loadEngine()).newProjectFiles(name, typeof a.lang === 'string' ? a.lang : 'en');
  // saved first: the Hub lists a project at its first save, and lets one go that has none a day after it was made
  // (docs/decisions/sync.md#create); then its room holds the same files, for every copy that joins
  const saved = await firstSave(token, b.id, name, files, route);
  const done = await applyTo(env, who, { id: b.id, rev: 0, files: {} }, diffFiles({}, files), FROM('new_project', { message: `new project ${name}` }));
  if ('error' in done) return text(`The project ${b.id} was made, but its files were not: ${done.error}`, true);
  const links = placeLinks({ project: b.id }, appOf(env));
  return data({
    project: b.id,
    name,
    compositions: ['main'],
    rev: done.rev,
    web: links.web,
    desktop: links.desktop,
    ...(saved ? { note: `MOGA may not open it yet: ${saved}` } : {}),
  });
}

/** POST /mcp/projects: the cloud server; null for any other path. Without a token it still lists every tool and runs
 * MOGA Hub's public ones, and answers any other tool with 401 and where to sign in (oauth.ts challenge), which starts the
 * client's OAuth: a client signs in when the server asks. A token that no longer signs anyone in answers 401 at once. */
export async function projectsMcpRoute(req: Request, u: URL, env: Env, route: Route): Promise<Response | null> {
  const chatgpt = u.pathname === MCP_CHATGPT;
  if (!chatgpt && u.pathname !== MCP_PROJECTS) return null;
  const headers = { 'content-type': 'application/json', ...cors };
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const who = token ? await whoIs(req, env) : null;
  if (token && (!who || who.admin)) return challenge(u.origin, 'this sign-in has ended; sign in to MOGA again', u.pathname);
  if (req.method !== 'POST')
    return new Response(JSON.stringify(error(null, -32000, `POST JSON-RPC messages to ${u.pathname}; this server keeps no stream`)), {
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
        instructions: chatgpt
          ? 'Search MOGA Hub components, media and design tokens without signing in. For cloud projects, sign in and use list_projects. Read the composition before editing. Changes sync to every open copy. Use open_in_moga to preview and export in MOGA.'
          : INSTRUCTIONS,
      });
      break;
    }
    case 'ping':
      out = reply(msg.id, {});
      break;
    case 'tools/list':
      out = reply(msg.id, { tools: await tools(chatgpt) });
      break;
    case 'tools/call': {
      const name = String(p.name);
      const args = (p.arguments as Record<string, unknown>) ?? {};
      const known = (await tools(chatgpt)).some((t) => t.name === name);
      if (known && !who && !HUB.some((t) => t.name === name)) return challenge(u.origin, 'sign in to MOGA', u.pathname);
      const r = !known
        ? null
        : who
          ? await call(env, who, token, name, args, route, u.origin).catch((e: Error) => text(e.message, true))
          : await hubCall(name, args, route, u.origin).catch((e: Error) => text(e.message, true));
      out = r ? reply(msg.id, r) : error(msg.id, -32602, `no tool ${name}`);
      break;
    }
    default:
      out = error(msg.id, -32601, `no method ${msg.method}`);
  }
  return new Response(JSON.stringify(out), { headers });
}
