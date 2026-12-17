// The Hub as a shadcn registry (docs/motion-spec.md, docs/decisions/hub.md#registry): every component of a listed
// package, as a registry item anyone installs into their own project with no account and no MOGA:
//   npx shadcn@latest add https://hub.trymoga.app/r/moga/motion/title-card.json
// An item copies the component's own source (its files as published, imports without .ts) and an index.ts that defines
// it with @moga/player, which comes in as an item of its own (/r/player.json). The code is theirs from then on. A
// component written in JSX ships as MOGA builds it (one component.js, its JSX made into DOM calls, with a .d.ts): MOGA's
// JSX makes real DOM elements, which no project's own JSX setting does.
//
//   GET /r/registry.json                  every item, without its files (shadcn's registry index)
//   GET /r/player.json                    @moga/player, its default theme preset and its HyperFrames glue (packages/player/dist)
//   GET /r/player-react.json              <Motion> for React; /r/player-remotion.json: <MotionClip> for Remotion
//   GET /r/theme.json                     the default preset's tokens as a shadcn theme (cssVars)
//   GET /r/<name>/<tag>.json              one component of a package, <name> without its @ (moga/motion, stat-tile)
//   GET /r/<name>.json                    a whole package: each of its components as a dependency
// The same components as ES modules a page imports with no build (/m/, esm below), and design tokens as CSS, Tailwind or
// DTCG (/t/, tokens-export.ts).
// Items are built from the package's bytes and kept in R2 by hash (registry/<FORMAT>/<hash>/<tag>.json), as component
// builds are (builds.ts). An item counts a download of its package, like /v1/blobs; a module counts a module load, not a download
// (counts.ts: it is fetched on every view of the page that imports it).
import { buildComponent } from '../ops/component-build.ts';
import { componentFolders, COPYLEFT, readAny } from '../ops/package-format.ts';
import { flattenTokens } from '../core/core.ts';
import { PLAYER_FILES, PLAYER_VERSION } from '../packages/player/dist/files.gen.ts';
import THEME from '../packages/player/dist/theme.js';
import { shadcnCssVars, toCss, toDtcg, toTailwind, type Flat } from './tokens-export.ts';
import { cors, fail, json, type Env, type Row } from './base.ts';

/** Bumped when what an item holds changes, so items kept under the old one are built again. */
export const REGISTRY_FORMAT = 1;
const SCHEMA = 'https://ui.shadcn.com/schema/registry-item.json';
/** Where installed files go in the project: under its components alias, one folder for MOGA's, a folder per component. */
const DIR = '@components/moga';
/** The default preset's name under /t/. */
export const PRESET_SLUG = 'm3-expressive';
const CODE = /\.(tsx?|jsx?|mjs)$/;
/** What a registry item may carry of a component folder: its code and the data and text it reads. Pictures and fonts stay on the Hub. */
const TEXT = /\.(tsx?|jsx?|mjs|json|css|md|txt|glsl|frag|vert|svg)$/;

export type RegistryFile = {
  path: string;
  type: string;
  target: string;
  content?: string;
};
export type RegistryItem = {
  $schema: string;
  name: string;
  type: string;
  title: string;
  description: string;
  author?: string;
  dependencies?: string[];
  registryDependencies?: string[];
  files: RegistryFile[];
  docs?: string;
  meta?: Record<string, unknown>;
};

/** The URL path of a package's items: @moga/motion -> moga/motion. */
export const itemPath = (name: string) => name.replace(/^@/, '');

/** Imports between a component's own files, without the .ts / .tsx a bundler-resolved project leaves off. */
export const plainImports = (code: string) => code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+?)\.tsx?\2/g, '$1$2$3$2');

/** The npm packages a component's code imports (bare specifiers), which the project must install. */
export function npmImports(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'".][^'"]*)['"]/g)) {
    const s = m[1];
    if (s.startsWith('node:') || s.startsWith('/')) continue;
    out.add(s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]);
  }
  return [...out].sort();
}

const lib = (f: string): RegistryFile => ({ path: `moga/${f}`, type: 'registry:lib', target: `${DIR}/${f}`, content: PLAYER_FILES[f] });

/** @moga/player as an item: the player, its types, the default theme preset and the HyperFrames glue. */
export function playerItem(origin: string): RegistryItem {
  return {
    $schema: SCHEMA,
    name: 'player',
    type: 'registry:lib',
    title: 'MOGA player',
    description: `Plays MOGA components in any web page: defines the element, fills its props, keeps the clock and moves it with M3 Expressive's springs. Version ${PLAYER_VERSION}.`,
    files: ['player.js', 'player.d.ts', 'theme.js', 'theme.d.ts', 'hyperframes.js', 'hyperframes.d.ts'].map(lib),
    docs: `Mount a component with its index: import TitleCard from "@/components/moga/title-card"; TitleCard.mount(el, { preset, duration: 5 }).play(). The preset (@/components/moga/theme.js) holds the colours and type; its font is Google Sans Flex (Google Fonts). In HyperFrames: follow(player, { start }) from @/components/moga/hyperframes.js. React: ${origin}/r/player-react.json. Remotion: ${origin}/r/player-remotion.json. ${origin}/r/registry.json lists every component.`,
    meta: { player: PLAYER_VERSION, license: 'MIT' },
  };
}

/** The items that are the player and its glue, by name. */
export function libItems(origin: string): Record<string, RegistryItem> {
  return {
    player: playerItem(origin),
    'player-react': {
      $schema: SCHEMA,
      name: 'player-react',
      type: 'registry:lib',
      title: 'MOGA player for React',
      description: '<Motion motion={TitleCard} time={t} />: a MOGA component in a React tree, at a time, a frame or playing.',
      dependencies: ['react'],
      registryDependencies: [`${origin}/r/player.json`],
      files: ['react.js', 'react.d.ts'].map(lib),
      docs: 'import { Motion } from "@/components/moga/react.js"; <Motion motion={TitleCard} preset={preset} duration={5} fit />',
      meta: { player: PLAYER_VERSION, license: 'MIT' },
    },
    'player-remotion': {
      $schema: SCHEMA,
      name: 'player-remotion',
      type: 'registry:lib',
      title: 'MOGA player for Remotion',
      description: "<MotionClip motion={TitleCard} />: a MOGA component at Remotion's current frame, sized to the composition; the render waits for its fonts.",
      dependencies: ['remotion'],
      registryDependencies: [`${origin}/r/player-react.json`],
      files: ['remotion.js', 'remotion.d.ts'].map(lib),
      docs: 'import { MotionClip } from "@/components/moga/remotion.js"; <Composition id="title" component={() => <MotionClip motion={TitleCard} preset={preset} />} width={1920} height={1080} fps={30} durationInFrames={150} />',
      meta: { player: PLAYER_VERSION, license: 'MIT' },
    },
  };
}

/** The default preset's tokens as a shadcn theme item: its CSS variables on :root and .dark, Tailwind names for them. */
export function themeItem(): RegistryItem & { cssVars: ReturnType<typeof shadcnCssVars> } {
  return {
    $schema: SCHEMA,
    name: 'theme',
    type: 'registry:theme',
    title: 'M3 Expressive (MOGA)',
    description: `${THEME.name}: the colours, corners and type MOGA's components are drawn in, as CSS variables (--md-sys-color-primary …) and Tailwind theme names (bg-primary, rounded-large).`,
    files: [],
    cssVars: shadcnCssVars(THEME.tokens),
    meta: { player: PLAYER_VERSION, license: 'MIT' },
  };
}

/** The design tokens a bundle carries (tokens/<path>.json, one DTCG node each), flattened as MOGA flattens them. */
export function tokensOf(bytes: Uint8Array): Flat {
  const { manifest: m, files } = readAny(bytes);
  if (m.kind !== 'bundle') return {};
  const tree: Record<string, unknown> = {};
  for (const i of m.items) {
    if (i.kind !== 'token') continue;
    const f = files[`tokens/${i.name}.json`];
    if (!f) continue;
    let at = tree;
    const parts = i.name.split('.');
    for (const p of parts.slice(0, -1)) at = (at[p] ??= {}) as Record<string, unknown>;
    at[parts[parts.length - 1]] = JSON.parse(new TextDecoder().decode(f));
  }
  return flattenTokens(tree as never) as Flat;
}

const bundleTokenCount = (row: Row) => {
  try {
    return (JSON.parse(String(row.items ?? '[]')) as { kind: string }[]).filter((i) => i.kind === 'token').length;
  } catch {
    return 0;
  }
};

type Pkg = {
  name: string;
  kind: string;
  version: string;
  hash: string;
  license: string;
  title: string;
  description: string;
  owner?: string;
};

/** Where a component's item is: a component package's at its name, a bundle's component under the bundle's. */
export const itemUrl = (origin: string, name: string, kind: string, tag: string) =>
  `${origin}/r/${itemPath(name)}${kind === 'component' ? '' : `/${tag}`}.json`;

/** Whether a component is written in JSX, so its item ships MOGA's build of it (built) rather than its source. */
export const usesJsx = (own: Record<string, string>) => Object.keys(own).some((f) => /\.(tsx|jsx)$/.test(f));

/** One component of a package as a registry item: its files (or, for JSX, MOGA's build of them), and index.ts defining it with the player. */
export function componentItem(pkg: Pkg, tag: string, own: Record<string, string>, origin: string, built?: string): RegistryItem {
  let schema: {
    title?: string;
    description?: string;
    properties?: Record<string, unknown>;
  } = {};
  try {
    schema = JSON.parse(own['schema.json'] ?? '{}');
  } catch {
    // an unreadable schema: the item says so in its index rather than refusing
  }
  const url = itemUrl(origin, pkg.name, pkg.kind, tag);
  if (built !== undefined)
    own = {
      'component.js': `// ${tag} from ${pkg.name}@${pkg.version}, built by MOGA from its JSX source (${origin}/v1/packages/${pkg.name}), ${pkg.license || 'no licence stated'}.\n${built}`,
      'component.d.ts': `declare const Component: CustomElementConstructor;\nexport default Component;\n`,
      ...(own['schema.json'] ? { 'schema.json': own['schema.json'] } : {}),
    };
  const entry = Object.keys(own).find((f) => /^component\.(tsx?|jsx?)$/.test(f));
  if (!entry) throw new Error(`${tag} has no component file`);
  const files: RegistryFile[] = [];
  const deps = new Set<string>();
  for (const [rel, text] of Object.entries(own).sort(([a], [b]) => a.localeCompare(b))) {
    if (!TEXT.test(rel) || rel.startsWith('preview/')) continue;
    const code = CODE.test(rel);
    if (code) for (const d of npmImports(text)) deps.add(d);
    files.push({
      path: `moga/${tag}/${rel}`,
      type: rel === entry ? 'registry:component' : 'registry:lib',
      target: `${DIR}/${tag}/${rel}`,
      content: code ? plainImports(text) : text,
    });
  }
  const title = schema.title || tag;
  const index = `// ${title}: ${schema.description ?? ''}
// ${pkg.name}@${pkg.version} from MOGA Hub (${url}), ${pkg.license || 'no licence stated'}. It plays with @moga/player (../player.js).
import { defineMotion } from '../player.js';
import Component from './${entry.replace(/\.(tsx?|jsx?)$/, '')}';

export const schema = ${JSON.stringify({ title, description: schema.description, properties: schema.properties ?? {} }, null, 2)};

export default defineMotion(${JSON.stringify(tag)}, Component, schema);
`;
  files.push({
    path: `moga/${tag}/index.ts`,
    type: 'registry:lib',
    target: `${DIR}/${tag}/index.ts`,
    content: index,
  });
  return {
    $schema: SCHEMA,
    name: tag,
    type: 'registry:component',
    title,
    description: schema.description ?? pkg.description,
    ...(pkg.owner ? { author: pkg.owner } : {}),
    ...(deps.size ? { dependencies: [...deps] } : {}),
    registryDependencies: [`${origin}/r/player.json`],
    files,
    docs: `${COPYLEFT.has(pkg.license) ? `${pkg.license}: a copyleft licence, whose terms follow this code into your project. ` : ''}${title} from ${pkg.name}. Mount it: import ${pascal(tag)} from "@/components/moga/${tag}"; import preset from "@/components/moga/theme.js"; ${pascal(tag)}.mount(element, { preset, duration: 5, props: { … } }).play(). Its props are in schema.properties.`,
    meta: {
      moga: {
        package: pkg.name,
        version: pkg.version,
        hash: pkg.hash,
        license: pkg.license,
        ...(COPYLEFT.has(pkg.license) ? { copyleft: true } : {}),
        hub: `${origin}/v1/packages/${pkg.name}`,
      },
    },
  };
}

/** A whole bundle as one item: each of its components as a dependency, its tokens as CSS variables. */
export function bundleItem(pkg: Pkg, tags: string[], flat: Flat, origin: string): RegistryItem & { cssVars?: ReturnType<typeof shadcnCssVars> } {
  return {
    $schema: SCHEMA,
    name: itemPath(pkg.name).replace('/', '-'),
    type: 'registry:item',
    title: pkg.title || pkg.name,
    description: pkg.description,
    registryDependencies: tags.map((t) => itemUrl(origin, pkg.name, pkg.kind, t)),
    files: [],
    ...(Object.keys(flat).length ? { cssVars: shadcnCssVars(flat) } : {}),
    meta: { moga: { package: pkg.name, version: pkg.version, hash: pkg.hash, license: pkg.license } },
  };
}

/** /m/<name>/<tag>.js: the component defined with the player, from the Hub's own URLs, for a page with no build. */
export function esmIndex(pkg: Pkg, tag: string, own: Record<string, string>, origin: string): string {
  let schema: { title?: string; description?: string; properties?: Record<string, unknown> } = {};
  try {
    schema = JSON.parse(own['schema.json'] ?? '{}');
  } catch {
    // as componentItem: an unreadable schema gives no props rather than no module
  }
  return `// ${schema.title || tag} from ${pkg.name}@${pkg.version} on MOGA Hub (${origin}/v1/packages/${pkg.name}), ${pkg.license || 'no licence stated'}.
//   import TitleCard from '${origin}/m/${itemPath(pkg.name)}${pkg.kind === 'component' ? '' : `/${tag}`}.js';
//   import preset from '${origin}/m/theme.js';
//   TitleCard.mount(document.querySelector('#stage'), { preset, duration: 5 }).play();
import { defineMotion } from '/m/player.js';
import Component from './${pkg.kind === 'component' ? itemPath(pkg.name).split('/').pop() : tag}/component.js';

export const schema = ${JSON.stringify({ title: schema.title || tag, description: schema.description, properties: schema.properties ?? {} }, null, 2)};

export default defineMotion(${JSON.stringify(tag)}, Component, schema);
`;
}

const pascal = (tag: string) => tag.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());

/** The component folders of a package's files: a component package's own files, or each of a bundle's components. */
export function componentsOf(bytes: Uint8Array): {
  manifest: ReturnType<typeof readAny>['manifest'];
  components: Record<string, Record<string, string>>;
} {
  const { manifest: m, files } = readAny(bytes);
  const text = new TextDecoder();
  const folders = componentFolders(m);
  const components: Record<string, Record<string, string>> = {};
  for (const [tag, prefix] of folders) {
    const own: Record<string, string> = {};
    for (const [rel, b] of Object.entries(files)) if (rel.startsWith(prefix) && TEXT.test(rel)) own[rel.slice(prefix.length)] = text.decode(b);
    components[tag] = own;
  }
  return { manifest: m, components };
}

const LISTED = `SELECT p.name, p.kind, p.tag, p.title, p.description, p.license, p.latest AS version, v.hash, v.items, CASE WHEN p.owner = 'moga' THEN 'MOGA' ELSE u.name END AS owner
  FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest LEFT JOIN users u ON u.id = p.owner
  WHERE p.listed = 1 AND p.visibility = 'public' AND v.state = 'listed' AND p.kind != 'source'`;

/** /r/<rest>: the package name and the component, from a path. */
function parse(rest: string): { name: string; tag?: string } | null {
  const s = rest
    .replace(/\.json$/, '')
    .split('/')
    .map(decodeURIComponent);
  if (!s[0]) return null;
  // moga/motion/title-card: scope, name, tag; moga/motion: a scoped package (or name/tag of an unscoped one: tried too)
  return s.length === 3
    ? { name: `@${s[0]}/${s[1]}`, tag: s[2] }
    : s.length === 2
      ? { name: `@${s[0]}/${s[1]}`, tag: undefined }
      : s.length === 1
        ? { name: s[0] }
        : null;
}

type Found = { row: Row; pkg: Pkg; tags: string[]; tag?: string };

/** The listed package a path names, and the component in it if it names one. */
async function lookup(env: Env, rest: string): Promise<Found | Response> {
  const p = parse(rest);
  if (!p) return fail(404, 'not found');
  // an unscoped package's component: <name>/<tag>
  let row = (await env.DB.prepare(`${LISTED} AND p.name = ?`).bind(p.name).first()) as Row | null;
  if (!row && p.tag === undefined && p.name.startsWith('@')) {
    const [n, t] = p.name.slice(1).split('/');
    row = (await env.DB.prepare(`${LISTED} AND p.name = ?`).bind(n).first()) as Row | null;
    if (row) {
      p.name = n;
      p.tag = t;
    }
  }
  if (!row) return fail(404, 'no such package on the Hub');
  const pkg: Pkg = {
    name: String(row.name),
    kind: String(row.kind),
    version: String(row.version),
    hash: String(row.hash),
    license: String(row.license ?? ''),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    owner: row.owner ? String(row.owner) : undefined,
  };
  const tags = componentTags(row);
  const tag = p.tag ?? (row.kind === 'component' ? String(row.tag) : undefined);
  if (tag !== undefined && !tags.includes(tag)) return fail(404, `${pkg.name} has no component ${tag}`);
  return { row, pkg, tags, tag };
}

async function bytesOf(env: Env, pkg: Pkg): Promise<Uint8Array | null> {
  const o = await env.BLOBS.get(`blobs/${pkg.hash}.mogapkg`);
  return o ? new Uint8Array(await o.arrayBuffer()) : null;
}

/** Kept in R2 by the package's hash, or made and kept. */
async function kept(env: Env, key: string, type: string, make: () => Promise<string | Response>): Promise<Response> {
  const headers = { 'content-type': type, 'cache-control': 'public, max-age=300', ...cors };
  const k = await env.BLOBS.get(key);
  if (k) return new Response(await k.arrayBuffer(), { headers });
  const made = await make();
  if (made instanceof Response) return made;
  const body = new TextEncoder().encode(made);
  await env.BLOBS.put(key, body, { httpMetadata: { contentType: type } });
  return new Response(body, { headers });
}

const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';

/** What a registry request counts toward its package: a download (/r/) or a module load (/m/). */
export type Count = 'download' | 'module';

export async function registryRoute(req: Request, env: Env, u: URL, count: (name: string, as: Count) => Promise<void>): Promise<Response | null> {
  if (req.method !== 'GET') return null;
  if (u.pathname.startsWith('/r/')) return await item(env, u, u.pathname.slice(3), count);
  if (u.pathname.startsWith('/m/')) return await esm(env, u, u.pathname.slice(3), count);
  if (u.pathname.startsWith('/t/')) return await tokens(env, u.pathname.slice(3));
  return null;
}

async function item(env: Env, u: URL, rest: string, count: (name: string, as: Count) => Promise<void>): Promise<Response> {
  const lib = libItems(u.origin)[rest.replace(/\.json$/, '')];
  if (lib) return json(lib, 200, 'public, max-age=300');
  if (rest === 'registry.json') return await index(env, u);
  if (rest === 'theme.json') return json(themeItem(), 200, 'public, max-age=300');
  if (!rest.endsWith('.json')) return fail(404, 'not found');
  const f = await lookup(env, rest.slice(0, -5));
  if (f instanceof Response) return f;
  const { pkg, tags, tag } = f;
  if (!tag) {
    // a whole bundle: one item that brings in each of its components, and its design tokens as CSS variables
    if (!tags.length && !bundleTokenCount(f.row)) return fail(404, 'this package holds no components or tokens');
    return await kept(env, `registry/${REGISTRY_FORMAT}/${pkg.hash}/_bundle.json`, 'application/json; charset=utf-8', async () => {
      const b = await bytesOf(env, pkg);
      const flat = b ? tokensOf(b) : {};
      return JSON.stringify(bundleItem(pkg, tags, flat, u.origin));
    });
  }
  await count(pkg.name, 'download');
  return await kept(env, `registry/${REGISTRY_FORMAT}/${pkg.hash}/${tag}.json`, 'application/json; charset=utf-8', async () => {
    const b = await bytesOf(env, pkg);
    if (!b) return fail(404, 'no such package');
    const own = componentsOf(b).components[tag] ?? {};
    let built: string | undefined;
    if (usesJsx(own)) {
      if (!env.BUILD) return fail(503, 'this hub has no esbuild to build a JSX component with');
      built = await buildComponent(env.BUILD, own);
    }
    return JSON.stringify(componentItem(pkg, tag, own, u.origin, built));
  });
}

/**
 * /m/: ES modules a page imports from the Hub with no install and no build (a HyperFrames composition, a CodePen):
 *   /m/player.js, /m/theme.js, /m/hyperframes.js     @moga/player's files
 *   /m/<name>/<tag>.js                               the component, defined with the player: import it, mount it
 *   /m/<name>/<tag>/component.js                     its code, built into one module as MOGA builds it
 */
async function esm(env: Env, u: URL, rest: string, count: (name: string, as: Count) => Promise<void>): Promise<Response> {
  if (/^(player|theme|hyperframes)\.js$/.test(rest))
    return new Response(PLAYER_FILES[rest], { headers: { 'content-type': JS, 'cache-control': 'public, max-age=300', ...cors } });
  const m = /^(.+?)(\/component)?\.js$/.exec(rest);
  if (!m) return fail(404, 'not found');
  const f = await lookup(env, m[1]);
  if (f instanceof Response) return f;
  const { pkg, tag } = f;
  if (!tag) return fail(404, 'name a component: /m/<package>/<component>.js');
  if (!m[2]) {
    await count(pkg.name, 'module');
    return await kept(env, `registry/${REGISTRY_FORMAT}/${pkg.hash}/${tag}.index.js`, JS, async () => {
      const b = await bytesOf(env, pkg);
      if (!b) return fail(404, 'no such package');
      return esmIndex(pkg, tag, componentsOf(b).components[tag] ?? {}, u.origin);
    });
  }
  return await kept(env, `registry/${REGISTRY_FORMAT}/${pkg.hash}/${tag}.component.js`, JS, async () => {
    if (!env.BUILD) return fail(503, 'this hub has no esbuild to build a component with');
    const b = await bytesOf(env, pkg);
    if (!b) return fail(404, 'no such package');
    return `// ${tag} from ${pkg.name}@${pkg.version}, built by MOGA (${u.origin}/v1/packages/${pkg.name}), ${pkg.license || 'no licence stated'}.\n${await buildComponent(env.BUILD, componentsOf(b).components[tag] ?? {})}`;
  });
}

/** /t/<name>.css | .tailwind.css | .json: a preset's or a bundle's design tokens (tokens-export.ts). */
async function tokens(env: Env, rest: string): Promise<Response> {
  const m = /^(.+?)\.(css|tailwind\.css|json)$/.exec(rest);
  if (!m) return fail(404, 'not found: /t/<name>.css, .tailwind.css or .json');
  let flat: Flat,
    title: string,
    extra = '';
  if (m[1] === PRESET_SLUG) {
    ({ tokens: flat } = THEME);
    title = THEME.name;
    extra = THEME.css ?? '';
  } else {
    const f = await lookup(env, m[1]);
    if (f instanceof Response) return f;
    const b = await bytesOf(env, f.pkg);
    flat = b ? tokensOf(b) : {};
    if (!Object.keys(flat).length) return fail(404, `${f.pkg.name} carries no design tokens`);
    title = `${f.pkg.name}@${f.pkg.version}`;
  }
  const headers = (type: string) => ({ 'content-type': type, 'cache-control': 'public, max-age=300', ...cors });
  if (m[2] === 'json') return new Response(JSON.stringify(toDtcg(flat), null, 2), { headers: headers('application/json; charset=utf-8') });
  return new Response(m[2] === 'css' ? toCss(flat, title, extra) : toTailwind(flat, title, extra), { headers: headers(CSS) });
}

/** The components a listed version holds, from its items (a component package: its own tag; a source package's are
 * the engine's format, which no web project plays: none). */
function componentTags(row: Row): string[] {
  if (row.kind === 'component') return [String(row.tag)];
  if (row.kind === 'source') return [];
  try {
    return (JSON.parse(String(row.items ?? '[]')) as { kind: string; name: string }[]).filter((i) => i.kind === 'component').map((i) => i.name);
  } catch {
    return [];
  }
}

async function index(env: Env, u: URL): Promise<Response> {
  const { results } = (await env.DB.prepare(`${LISTED} ORDER BY p.name`).all()) as { results: Row[] };
  const items = [
    ...Object.values(libItems(u.origin)).map((i) => ({
      name: i.name,
      type: i.type,
      title: i.title,
      description: i.description,
      url: `${u.origin}/r/${i.name}.json`,
    })),
    { name: 'theme', type: 'registry:theme', title: themeItem().title, description: themeItem().description, url: `${u.origin}/r/theme.json` },
  ] as Record<string, unknown>[];
  for (const r of results)
    for (const tag of componentTags(r)) {
      items.push({
        name: tag,
        type: 'registry:component',
        title: tag,
        description: String(r.description ?? ''),
        url: itemUrl(u.origin, String(r.name), String(r.kind), tag),
        meta: {
          moga: { package: r.name, version: r.version, license: r.license },
        },
      });
    }
  return json(
    {
      $schema: 'https://ui.shadcn.com/schema/registry.json',
      name: 'moga',
      homepage: 'https://trymoga.app/market',
      items,
    },
    200,
    'public, max-age=300',
  );
}
