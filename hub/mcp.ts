// The Hub as a remote MCP server (docs/decisions/hub.md#agents): an agent anywhere finds a motion component, reads it,
// and takes its code or its design tokens, with no account and no MOGA. Streamable HTTP, stateless: each POST /mcp is
// one JSON-RPC message answered with JSON (no session, no SSE stream), which is all its read-only tools need.
//   claude mcp add --transport http moga https://hub.trymoga.app/mcp
// Each tool answers from the Hub's own public routes (route), so it says exactly what /v1/items, /r/ and /t/ say.
import { CLI_JS, CLI_TGZ } from '../packages/cli/dist/files.gen.ts';
import { MOTION_SPEC } from '../packages/player/dist/spec.gen.ts';
import { cors } from './base.ts';
import { PRESET_SLUG } from './registry.ts';

export const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> };
export type Route = (path: string, init?: RequestInit) => Promise<Response>;

export const TOOLS = [
  {
    name: 'search_components',
    title: 'Search motion components',
    description:
      'Search the motion components on MOGA Hub: animated titles, lower thirds, transitions, charts, product shots. Each result has its install URL (a shadcn registry item) and its module URL (an ES module a page imports with no build). Free, no account.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to match in the name, title or description; empty lists the most recent.' },
        limit: { type: 'number', description: 'At most this many, 1 to 50. Default 20.' },
      },
    },
    annotations: { title: 'Search motion components', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_component',
    title: 'Get a motion component',
    description:
      "One component's source files, its props (JSON Schema) and how to play it in a web page, React, Remotion or HyperFrames. name is a component's name with its package (moga/motion/title-card, stat-tile), or its install URL.",
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'moga/motion/title-card, @moga/stat-tile, or the install URL' } },
      required: ['name'],
    },
    annotations: { title: 'Get a motion component', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_tokens',
    title: 'Get design tokens',
    description: `Design tokens as CSS variables (light and dark), Tailwind v4 theme variables, or DTCG JSON: the default M3 Expressive preset (${PRESET_SLUG}) or a package's (moga/brand-kit).`,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: `${PRESET_SLUG} (default) or a package` },
        format: { type: 'string', enum: ['css', 'tailwind', 'json'], description: 'Default css.' },
      },
    },
    annotations: { title: 'Get design tokens', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'search_media',
    title: 'Search sound effects, music, pictures and video',
    description:
      'Search the media on MOGA Hub: sound effects (whooshes, pops, clicks, risers, impacts, glitches, transitions…), music, pictures and video, by words in their title, description or tags. type narrows to image, video or audio; use to what it is for (sfx, music, voice, ambience; footage, loop, overlay; photo, illustration, texture, icon, background). Each result has its duration, size, licence and credit, a preview to hear or see, and its file URL (the file itself, free to use; credit the author when the licence is CC-BY).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to match, e.g. "whoosh slide-in"; empty lists the most recent.' },
        type: { type: 'string', enum: ['image', 'video', 'audio'] },
        use: { type: 'string', description: 'sfx, music, voice, ambience, footage, loop, overlay, photo, illustration, texture, icon or background' },
        limit: { type: 'number', description: 'At most this many, 1 to 50. Default 20.' },
      },
    },
    annotations: { title: 'Search sound effects, music, pictures and video', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'read_spec',
    title: 'Read the motion component spec',
    description:
      'The contract a motion component keeps with any host (its folder, renderAt, ctx, props, tokens, hosts): read it before writing a component of your own.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Read the motion component spec', readOnlyHint: true, openWorldHint: false },
  },
] as const;

const reply = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const error = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

/** A name an agent gives, as the path under /r/ and /m/: an install URL, @scope/name[/tag], or scope/name[/tag]. */
export function itemPathOf(name: string): string {
  const s = name.trim();
  const url = /\/[rm]\/(.+?)\.(json|js)$/.exec(s);
  return (url ? url[1] : s).replace(/^@/, '').replace(/\.json$/, '');
}

/** Runs one of TOOLS; null for a tool it does not have. The signed-in server (mcp-projects.ts) offers them too. */
export async function call(name: string, a: Record<string, unknown>, route: Route, origin: string) {
  if (name === 'search_components') {
    const limit = Math.min(50, Math.max(1, Number(a.limit) || 20));
    const r = await route(`/v1/items?kind=component&limit=${limit}&q=${encodeURIComponent(String(a.query ?? ''))}`);
    const { items } = (await r.json()) as {
      items: {
        name: string;
        title?: string;
        description?: string;
        install?: string;
        module?: string;
        package: { name: string; version: string; license?: string };
      }[];
    };
    if (!items.length) return text(`No component matches "${a.query ?? ''}".`);
    const out = items.map((i) => ({
      name: itemPathOf(i.install ?? i.name),
      title: i.title,
      description: i.description,
      package: `${i.package.name}@${i.package.version}`,
      license: i.package.license,
      install: i.install,
      module: i.module,
    }));
    return text(JSON.stringify(out, null, 2));
  }
  if (name === 'get_component') {
    const path = itemPathOf(String(a.name ?? ''));
    if (!path) return text('name is required', true);
    const r = await route(`/r/${path}.json`);
    if (!r.ok) return text(`${a.name}: ${((await r.json()) as { error?: string }).error ?? r.status}`, true);
    const item = (await r.json()) as { name: string; title?: string; files: { path: string; content?: string }[]; dependencies?: string[]; docs?: string };
    const tag = item.name;
    const pascal = tag.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());
    const usage = `# ${item.title ?? tag}

Install the source into a project (shadcn, any web framework):
  npx shadcn@latest add ${origin}/r/${path}.json
or with no shadcn setup:
  npx motioncn-cli add ${path}
${item.dependencies?.length ? `npm packages it imports: ${item.dependencies.join(', ')}\n` : ''}
A page with no build:
  import ${pascal} from '${origin}/m/${path}.js';
  import preset from '${origin}/m/theme.js';
  ${pascal}.mount(document.querySelector('#stage'), { preset, duration: 5, props: { /* see schema */ } }).play();

React (${origin}/r/player-react.json):   <Motion motion={${pascal}} preset={preset} duration={5} fit />
Remotion (${origin}/r/player-remotion.json): <MotionClip motion={${pascal}} preset={preset} />
HyperFrames: follow(${pascal}.mount(el, { preset, duration: 5 }), { start }) from ${origin}/m/hyperframes.js

The player items are player, player-react and player-remotion at the Hub's root (${origin}/r/player-react.json), under no package. Each .js file ships with its .d.ts, so TypeScript needs no allowJs. Its font is Google Sans Flex (Google Fonts). Files follow.`;
    const files = item.files.map((f) => `--- ${f.path}\n${f.content ?? ''}`).join('\n\n');
    return text(`${usage}\n\n${files}`);
  }
  if (name === 'get_tokens') {
    const fmt = String(a.format ?? 'css');
    if (!['css', 'tailwind', 'json'].includes(fmt)) return text('format is css, tailwind or json', true);
    const path = itemPathOf(String(a.name ?? PRESET_SLUG) || PRESET_SLUG);
    const r = await route(`/t/${path}.${fmt === 'tailwind' ? 'tailwind.css' : fmt}`);
    if (!r.ok) return text(`${path}: ${((await r.json()) as { error?: string }).error ?? r.status}`, true);
    return text(await r.text());
  }
  if (name === 'search_media') {
    const limit = Math.min(50, Math.max(1, Number(a.limit) || 20));
    const qs = new URLSearchParams({ kind: 'media', limit: String(limit), q: String(a.query ?? '') });
    if (a.type) qs.set('type', String(a.type));
    if (a.use) qs.set('use', String(a.use));
    const r = await route(`/v1/items?${qs}`);
    if (!r.ok) return text(((await r.json()) as { error?: string }).error ?? String(r.status), true);
    const { items } = (await r.json()) as {
      items: {
        name: string;
        title?: string;
        description?: string;
        media?: { type?: string; use?: string; duration?: number; width?: number; height?: number; loop?: unknown; bpm?: number; credit?: unknown };
        audio?: string;
        sprite?: string;
        previews?: Record<string, string>;
        file?: string;
        package: { name: string; version: string; license?: string };
      }[];
    };
    if (!items.length) return text(`No media matches "${a.query ?? ''}".`);
    const out = items.map((i) => {
      const { peaks: _peaks, ...media } = (i.media ?? {}) as Record<string, unknown>;
      return {
        name: i.name,
        title: i.title,
        description: i.description,
        ...media,
        package: `${i.package.name}@${i.package.version}`,
        license: i.package.license,
        file: i.file,
        preview: i.audio ?? i.sprite ?? i.previews?.light,
        import: `moga hub_import ${i.package.name} --items media:${i.name}`,
      };
    });
    return text(JSON.stringify(out, null, 2));
  }
  if (name === 'read_spec') return text(MOTION_SPEC);
  return null;
}

/** What an agent reads first (llmstxt.org): what the Hub offers outside MOGA, and every component with its links. */
export async function llmsTxt(origin: string, route: Route): Promise<string> {
  const { items } = (await (await route('/v1/items?kind=component&limit=100')).json()) as {
    items: { name: string; title?: string; description?: string; install?: string; module?: string; package: { name: string; license?: string } }[];
  };
  return `# MOGA Hub

> Motion components (animated titles, lower thirds, transitions, charts, product shots) and design tokens, free to install, import and download with no account. Each component is plain web code that draws any frame from its time, so it plays in a web page, React, Remotion and HyperFrames and renders the same frames MOGA does.

- Install a component's source into a project: \`npx shadcn@latest add ${origin}/r/<name>.json\`, or with no shadcn setup \`npx motioncn-cli add <name>\`.
- Import it in a page with no build: \`import X from '${origin}/m/<name>.js'\` and \`import preset from '${origin}/m/theme.js'\`, then \`X.mount(element, { preset, duration: 5, props }).play()\`.
- React: ${origin}/r/player-react.json (\`<Motion>\`). Remotion: ${origin}/r/player-remotion.json (\`<MotionClip>\`). HyperFrames: \`follow(player, { start })\` from ${origin}/m/hyperframes.js.
- Design tokens: ${origin}/t/${PRESET_SLUG}.css (CSS variables, light and dark), .tailwind.css (Tailwind v4), .json (DTCG).
- MCP server (streamable HTTP, no auth): ${origin}/mcp, tools search_components, get_component, get_tokens, search_media, read_spec.
- Sound effects, music, pictures and video: ${origin}/v1/items?kind=media&type=<image|video|audio>&use=<sfx|music|…>&q=<words> (JSON, each with a preview and its file URL; credit the author when its licence is CC-BY).
- Search: ${origin}/v1/items?kind=component&q=<words> (JSON, each with install and module URLs).

## Docs

- [Motion component spec](${origin}/llms-full.txt): the contract a component keeps with any host; read it before writing one.
- [Registry index](${origin}/r/registry.json): every item in shadcn's format.

## Components

${items.map((i) => `- [${i.title || i.name}](${i.install}): ${(i.description ?? '').replace(/\s+/g, ' ')} (${i.package.name}${i.package.license ? `, ${i.package.license}` : ''}; module ${i.module})`).join('\n')}
`;
}

/** The routes for agents and terminals: /mcp, /llms.txt, /llms-full.txt, /cli.js, /cli.tgz. */
export async function agentRoute(req: Request, u: URL, route: Route): Promise<Response | null> {
  const cache = { 'cache-control': 'public, max-age=300', ...cors };
  if (req.method === 'GET' && u.pathname === '/llms.txt')
    return new Response(await llmsTxt(u.origin, route), { headers: { 'content-type': 'text/plain; charset=utf-8', ...cache } });
  if (req.method === 'GET' && u.pathname === '/llms-full.txt')
    return new Response(MOTION_SPEC, { headers: { 'content-type': 'text/plain; charset=utf-8', ...cache } });
  if (req.method === 'GET' && u.pathname === '/cli.js')
    return new Response(CLI_JS, { headers: { 'content-type': 'text/javascript; charset=utf-8', ...cache } });
  if (req.method === 'GET' && u.pathname === '/cli.tgz')
    return new Response(
      Uint8Array.from(atob(CLI_TGZ), (c) => c.charCodeAt(0)),
      { headers: { 'content-type': 'application/gzip', ...cache } },
    );
  return await mcpRoute(req, u, route);
}

/** POST /mcp (and GET, which a stateless server answers with 405 as the transport says). */
async function mcpRoute(req: Request, u: URL, route: Route): Promise<Response | null> {
  if (u.pathname !== '/mcp') return null;
  const headers = { 'content-type': 'application/json', ...cors };
  if (req.method !== 'POST')
    return new Response(JSON.stringify(error(null, -32000, 'POST JSON-RPC messages to /mcp; this server keeps no stream')), {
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
  // a notification (no id) is accepted and answered with nothing
  if (msg.id === undefined) return new Response(null, { status: 202, headers: cors });
  const p = msg.params ?? {};
  let out: unknown;
  switch (msg.method) {
    case 'initialize': {
      const asked = String(p.protocolVersion ?? '');
      out = reply(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'motioncn', title: 'MOGA Hub: motion components', version: '1.0.0' },
        instructions:
          'Find motion components with search_components, then get_component for its code and how to play it (web page, React, Remotion, HyperFrames). get_tokens gives the colours, corners and type as CSS or Tailwind. search_media finds sound effects, music, pictures and video, each with its file. Everything is free and needs no account.',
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
      const r = await call(String(p.name), (p.arguments as Record<string, unknown>) ?? {}, route, u.origin);
      out = r ? reply(msg.id, r) : error(msg.id, -32602, `no tool ${String(p.name)}`);
      break;
    }
    default:
      out = error(msg.id, -32601, `no method ${msg.method}`);
  }
  return new Response(JSON.stringify(out), { headers });
}
