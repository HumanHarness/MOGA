// The Hub as a shadcn registry (hub/registry.ts) and the player it ships (packages/player, scripts/player-package.ts):
// against the Worker in this process on an in-memory database and bucket, as test/hub.test.ts runs it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import crypto from 'node:crypto';
import { npmImports, plainImports, tokensOf, type RegistryItem } from '../hub/registry.ts';
import { shadcnCssVars, toCss } from '../hub/tokens-export.ts';
import { contentHash, zipPackage } from '../ops/package-format.ts';
import { PLAYER_FILES } from '../packages/player/dist/files.gen.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, pending, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const author = createContext(tmpProject());
const REPO = path.resolve(import.meta.dirname, '..');
const get = async (p: string) => {
  const r = await fetch(base + p);
  return { status: r.status, body: (await r.json()) as any };
};

// a plain TypeScript component with a helper file (MOGA's own title card), and one written in JSX
fs.cpSync(path.join(REPO, 'examples/motion/components/title-card'), path.join(author.project.dir, 'components/title-card'), { recursive: true });
const jsx = path.join(author.project.dir, 'components/new-badge');
fs.mkdirSync(jsx, { recursive: true });
fs.writeFileSync(
  path.join(jsx, 'component.tsx'),
  `export default class extends HTMLElement {\n  renderAt(t: number, p: { label: string }) {\n    this.replaceChildren(<b class="badge">{p.label} {t.toFixed(1)}</b>);\n  }\n}\n`,
);
fs.writeFileSync(
  path.join(jsx, 'schema.json'),
  JSON.stringify({
    title: 'Badge',
    description: 'A label',
    properties: { label: { type: 'string', default: 'New' } },
  }),
);
await registry.run(
  'hub_publish',
  {
    tag: 'title-card',
    version: '1.0.0',
    name: '@moga/title-card',
    preview: false,
  },
  author,
);
await registry.run('hub_publish', { tag: 'new-badge', version: '1.0.0', name: 'new-badge', preview: false }, author);

test('the player files are what packages/player builds', () => {
  execFileSync(process.execPath, [path.join(REPO, 'scripts/player-package.ts'), '--check'], { stdio: 'pipe' });
});

test('imports between a component’s files lose .ts; npm imports are found', () => {
  assert.equal(
    plainImports(`import { a } from './motion.ts';\nimport b from "../x/y.tsx";\nimport c from './keep.js';`),
    `import { a } from './motion';\nimport b from "../x/y";\nimport c from './keep.js';`,
  );
  assert.deepEqual(npmImports(`import * as THREE from 'three';\nimport x from '@scope/pkg/sub';\nimport './local.ts';\nimport fs from 'node:fs';`), [
    '@scope/pkg',
    'three',
  ]);
});

test('registry.json lists the player and every listed component, each at its item', async () => {
  const { status, body } = await get('/r/registry.json');
  assert.equal(status, 200);
  const urls = body.items.map((i: { url: string }) => i.url.slice(base.length));
  assert.deepEqual(urls.sort(), [
    '/r/moga/title-card.json',
    '/r/new-badge.json',
    '/r/player-react.json',
    '/r/player-remotion.json',
    '/r/player.json',
    '/r/theme.json',
  ]);
});

test('a component item copies its source and an index that defines it with the player', async () => {
  const { status, body } = (await get('/r/moga/title-card.json')) as {
    status: number;
    body: RegistryItem;
  };
  assert.equal(status, 200);
  assert.equal(body.name, 'title-card');
  assert.equal(body.type, 'registry:component');
  assert.deepEqual(body.registryDependencies, [`${base}/r/player.json`]);
  const byPath = Object.fromEntries(body.files.map((f) => [f.path, f]));
  assert.deepEqual(Object.keys(byPath).sort(), [
    'moga/title-card/component.ts',
    'moga/title-card/index.ts',
    'moga/title-card/motion.ts',
    'moga/title-card/schema.json',
  ]);
  assert.equal(byPath['moga/title-card/component.ts'].target, '@components/moga/title-card/component.ts');
  assert.match(byPath['moga/title-card/component.ts'].content!, /from '\.\/motion';/, 'its own imports lose .ts');
  const index = byPath['moga/title-card/index.ts'].content!;
  assert.match(index, /import \{ defineMotion \} from '\.\.\/player\.js';/);
  assert.match(index, /export default defineMotion\("title-card", Component, schema\);/);
  assert.match(index, /@moga\/title-card@1\.0\.0 .*MIT/);
  assert.equal(body.meta?.moga && (body.meta.moga as { version: string }).version, '1.0.0');
  const counted = await get('/v1/packages/@moga/title-card');
  assert.ok(counted.body.imports >= 1, 'an item counts a download of its package');
});

test('a JSX component ships as MOGA builds it, with types', async () => {
  const { body } = (await get('/r/new-badge.json')) as { body: RegistryItem };
  const byPath = Object.fromEntries(body.files.map((f) => [f.path, f]));
  assert.deepEqual(Object.keys(byPath).sort(), [
    'moga/new-badge/component.d.ts',
    'moga/new-badge/component.js',
    'moga/new-badge/index.ts',
    'moga/new-badge/schema.json',
  ]);
  assert.match(byPath['moga/new-badge/component.js'].content!, /__mogaH\("b"/, 'its JSX became DOM calls');
  assert.equal(byPath['moga/new-badge/component.js'].type, 'registry:component');
});

test('the player item ships the built player, its theme preset and the HyperFrames glue; unknown items are 404', async () => {
  const { body } = (await get('/r/player.json')) as { body: RegistryItem };
  assert.deepEqual(
    body.files.map((f) => f.target).sort(),
    ['hyperframes.d.ts', 'hyperframes.js', 'player.d.ts', 'player.js', 'theme.d.ts', 'theme.js'].map((f) => `@components/moga/${f}`),
  );
  for (const f of body.files) assert.equal(f.content, PLAYER_FILES[f.path.slice('moga/'.length)]);
  const player = body.files.find((f) => f.path === 'moga/player.js')!.content!;
  assert.match(player, /export \{[^}]*defineMotion/);
  assert.doesNotMatch(player, /md\.sys\.color\./, 'no colours in the player: they are the preset’s');
  assert.match(body.files.find((f) => f.path === 'moga/theme.js')!.content!, /md\.sys\.color\.primary/);
  assert.equal((await get('/r/moga/nothing.json')).status, 404);
  assert.equal((await get('/r/moga/title-card/other.json')).status, 404);
});

test('React and Remotion glue are items of their own, each bringing in what it builds on', async () => {
  const react = (await get('/r/player-react.json')).body as RegistryItem;
  assert.deepEqual(react.dependencies, ['react']);
  assert.deepEqual(react.registryDependencies, [`${base}/r/player.json`]);
  assert.match(react.files.find((f) => f.path === 'moga/react.js')!.content!, /export \{\s*Motion\s*\}/);
  const remotion = (await get('/r/player-remotion.json')).body as RegistryItem;
  assert.deepEqual(remotion.dependencies, ['remotion']);
  assert.deepEqual(remotion.registryDependencies, [`${base}/r/player-react.json`]);
  const code = remotion.files.find((f) => f.path === 'moga/remotion.js')!.content!;
  assert.match(code, /from "\.\/react\.js"/, 'it imports the React glue beside it');
  assert.match(code, /delayRender/, 'the render waits for the frame to load');
});

test('/m/ serves a component as ES modules a page imports with no build', async () => {
  const index = await fetch(`${base}/m/moga/title-card.js`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type')!, /javascript/);
  const text = await index.text();
  assert.match(text, /import \{ defineMotion \} from '\/m\/player\.js';/);
  assert.match(text, /import Component from '\.\/title-card\/component\.js';/);
  assert.match(text, /export default defineMotion\("title-card", Component, schema\);/);
  // the relative import lands on the built component: one module, no imports left
  const component = await (await fetch(new URL('./title-card/component.js', `${base}/m/moga/title-card.js`))).text();
  assert.doesNotMatch(component, /^\s*import /m);
  assert.match(component, /export \{[^}]*as default/);
  assert.equal(await (await fetch(`${base}/m/player.js`)).text(), PLAYER_FILES['player.js']);
  assert.equal((await fetch(`${base}/m/hyperframes.js`)).status, 200);
  assert.equal((await fetch(`${base}/m/new-badge.js`)).status, 200);
  assert.equal((await fetch(`${base}/m/moga/nothing.js`)).status, 404);
});

test('/r/ counts a download of its package (once per IP a day, with /v1/blobs); /m/ counts a module load, not a download', async () => {
  const card = async () => {
    await Promise.all(pending);
    return (await get('/v1/packages/new-badge')).body as { imports: number; module_loads: number; hash: string };
  };
  const today = new Date().toISOString().slice(0, 10);
  const downloadsToday = async () =>
    (await env.DB.prepare(`SELECT count FROM downloads WHERE name = 'new-badge' AND day = ?`).bind(today).first<{ count: number }>())?.count ?? 0;
  const as = (ip: string) => ({ headers: { 'cf-connecting-ip': ip } });
  const start = await card();
  const startToday = await downloadsToday();
  // a page that imports the component, viewed three times: three module loads, no download, nothing for hot
  for (let i = 0; i < 3; i++) assert.equal((await fetch(`${base}/m/new-badge.js`, as('192.0.2.1'))).status, 200);
  assert.equal((await fetch(`${base}/m/new-badge/component.js`, as('192.0.2.1'))).status, 200, 'its code, which the module imports, counts nothing more');
  let c = await card();
  assert.equal(c.imports, start.imports);
  assert.equal(c.module_loads, start.module_loads + 3);
  const day = await env.DB.prepare(`SELECT count FROM module_loads WHERE name = 'new-badge' AND day = ?`).bind(today).first<{ count: number }>();
  assert.equal(day!.count, c.module_loads, 'module loads count per UTC day too');
  assert.equal(await downloadsToday(), startToday, 'nothing in downloads, which hot and rising read');

  // a shadcn install is a download, once per IP a day, the package file from the same IP included
  await fetch(`${base}/r/new-badge.json`, as('192.0.2.2'));
  await fetch(`${base}/r/new-badge.json`, as('192.0.2.2'));
  c = await card();
  assert.equal(c.imports, start.imports + 1);
  await fetch(`${base}/v1/blobs/${c.hash}`, as('192.0.2.2'));
  assert.equal((await card()).imports, start.imports + 1, 'the same IP took it as a shadcn item today');
  await fetch(`${base}/v1/blobs/${c.hash}`, as('192.0.2.3'));
  assert.equal((await card()).imports, start.imports + 2, 'another IP downloading the package file counts');
  assert.equal((await card()).module_loads, start.module_loads + 3);
  assert.equal(await downloadsToday(), startToday + 2);
});

test('/t/ serves the default preset as CSS variables, Tailwind and DTCG, and /r/theme.json as a shadcn theme', async () => {
  const css = await (await fetch(`${base}/t/m3-expressive.css`)).text();
  assert.match(css, /:root \{\n[^}]*--md-sys-color-primary: #/);
  assert.match(css, /:root\.dark, :root\[data-theme="dark"\] \{\n[^}]*--md-sys-color-primary: #/);
  assert.match(css, /@media \(prefers-color-scheme: dark\)/);
  assert.match(css, /--md-sys-shape-corner-large: 16px;/);
  assert.doesNotMatch(css, /\[object Object\]/);
  const tw = await (await fetch(`${base}/t/m3-expressive.tailwind.css`)).text();
  assert.match(tw, /@theme inline \{[^}]*--color-primary: var\(--md-sys-color-primary\);/);
  assert.match(tw, /--radius-large: var\(--md-sys-shape-corner-large\);/);
  const dtcg = (await get('/t/m3-expressive.json')).body;
  assert.equal(dtcg.md.sys.color.primary.$type, 'color');
  assert.ok(dtcg.md.sys.color.primary.$extensions.dark, 'the dark scheme travels as MOGA writes it');
  const theme = (await get('/r/theme.json')).body;
  assert.equal(theme.type, 'registry:theme');
  assert.match(theme.cssVars.light['md-sys-color-primary'], /^#/);
  assert.match(theme.cssVars.dark['md-sys-color-primary'], /^#/);
  assert.equal(theme.cssVars.theme['color-primary'], 'var(--md-sys-color-primary)');
  assert.equal((await fetch(`${base}/t/m3-expressive.scss`)).status, 404);
  assert.equal((await fetch(`${base}/t/moga/title-card.css`)).status, 404, 'a package with no tokens has none to serve');
});

test('a bundle’s own tokens come out flattened as MOGA reads them, with their dark values', () => {
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  const files = {
    'tokens/brand.red.json': enc({ $type: 'color', $value: '#ff0000', $extensions: { dark: '#ff8888' } }),
    'tokens/brand.gap.json': enc({ $type: 'dimension', $value: '24px' }),
  };
  const hashes = Object.fromEntries(Object.entries(files).map(([k, b]) => [k, crypto.createHash('sha256').update(b).digest('hex')]));
  const bytes = zipPackage(
    {
      format: 1,
      kind: 'bundle',
      name: 'brand-kit',
      version: '1.0.0',
      title: 'Brand',
      description: '',
      license: 'MIT',
      folder: 'Brand',
      items: [
        { kind: 'token', name: 'brand.red' },
        { kind: 'token', name: 'brand.gap' },
      ],
      files: hashes,
      hash: contentHash(hashes),
    },
    files,
  );
  const flat = tokensOf(bytes);
  assert.deepEqual(flat['brand.red'], { type: 'color', value: '#ff0000', dark: '#ff8888' });
  const vars = shadcnCssVars(flat);
  assert.equal(vars.light['brand-red'], '#ff0000');
  assert.equal(vars.dark['brand-red'], '#ff8888');
  assert.equal(vars.theme['color-red'], undefined, 'only md.sys colour roles and color.* paths get Tailwind names');
  assert.match(toCss(flat, 'brand-kit'), /--brand-gap: 24px;/);
});

const rpc = async (method: string, params?: object, id: number | null = 1) => {
  const r = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, ...(params ? { params } : {}) }),
  });
  return { status: r.status, body: r.status === 202 ? null : ((await r.json()) as any) };
};

test('/mcp is a stateless MCP server: read-only tools that answer from the public routes', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.ok(init.body.result.capabilities.tools);
  assert.equal((await rpc('notifications/initialized', undefined, null)).status, 202);
  const tools = (await rpc('tools/list')).body.result.tools.map((t: { name: string }) => t.name);
  assert.deepEqual(tools, ['search_components', 'get_component', 'get_tokens', 'search_media', 'read_spec']);
  const found = JSON.parse((await rpc('tools/call', { name: 'search_components', arguments: { query: 'title' } })).body.result.content[0].text);
  assert.equal(found[0].name, 'moga/title-card');
  assert.equal(found[0].install, `${base}/r/moga/title-card.json`);
  assert.equal(found[0].module, `${base}/m/moga/title-card.js`);
  const got = (await rpc('tools/call', { name: 'get_component', arguments: { name: found[0].install } })).body.result.content[0].text;
  assert.match(got, /npx shadcn@latest add .*\/r\/moga\/title-card\.json/);
  assert.match(got, /--- moga\/title-card\/component\.ts\n/);
  const css = (await rpc('tools/call', { name: 'get_tokens', arguments: { format: 'tailwind' } })).body.result.content[0].text;
  assert.match(css, /@theme inline/);
  const spec = (await rpc('tools/call', { name: 'read_spec' })).body.result.content[0].text;
  assert.match(spec, /path\.out.*ease: "bezier".*--from 0 --to 29.*--frames.*--device-fonts.*mesa-vulkan-drivers/s);
  assert.match(spec, /Particle forces and variation in MOGA TSX.*speedVariance=.*lifeVariance=.*sizeVariance=.*turbulence=.*attractor=/s);
  assert.match(spec, /^# Motion components: the spec/);
  assert.match(spec, /<Composition blend="linear">.*blend="srgb"/s);
  assert.match(spec, /overlay.*softLight.*colorSpace: "oklab".*colorSpace: "lch".*CBDT.*OpenType-SVG.*unsupportedGlyphs/s);
  assert.match(spec, /Particle copies in a MOGA TSX composition.*align="velocity".*opacityOverLife.*scaleOverLife.*p\.vx.*p\.vy.*motionBlurOff/s);
  assert.match(spec, /Camera framing in MOGA TSX.*1× to 4×.*2×.*focusOn=\{ref\("subject"\)\}.*focusDistance/s);
  assert.match(spec, /motionPath=\{ref\("route"\)\}.*motionProgress=.*damping ratio.*c\/\(2√\(km\)\)/s);
  assert.match(spec, /Shape strokes in a MOGA TSX composition.*lineCap.*lineJoin.*miterLimit.*dash=.*dashOffset/s);
  assert.match(spec, /Trimming paths in a MOGA TSX composition.*trimStart.*trimEnd.*trimBy="length".*trimBy="parameter".*trimOffset=\{-0\.25\}.*<Trim>/s);
  assert.match(spec, /Motion blur.*motionBlur=\{180\}.*shutter=\{180\}.*camera zoom.*motionBlurOff.*300 screen pixels/s);
  assert.match(spec, /Text marks and paths in a MOGA TSX composition.*marks=.*pathOffset="50px".*baselineShift=.*pathOffset=\{0\.25\}/s);
  assert.match(spec, /<Emitter>.*100,000 particle candidates.*particle-limit.*older candidates first/s);
  const missing = (await rpc('tools/call', { name: 'get_component', arguments: { name: 'moga/nothing' } })).body.result;
  assert.equal(missing.isError, true);
  assert.equal((await rpc('tools/call', { name: 'nope' })).body.error.code, -32602);
  assert.equal((await rpc('resources/list')).body.error.code, -32601);
  assert.equal((await fetch(`${base}/mcp`)).status, 405);
});

test('/llms.txt says what the Hub offers outside MOGA and lists every component with its links', async () => {
  const txt = await (await fetch(`${base}/llms.txt`)).text();
  assert.match(txt, /^# MOGA Hub\n\n> /);
  assert.match(txt, /- \[Title card\]\(.*\/r\/moga\/title-card\.json\): .*module .*\/m\/moga\/title-card\.js\)/);
  assert.match(txt, /\/mcp/);
  assert.match(await (await fetch(`${base}/llms-full.txt`)).text(), /^# Motion components: the spec/);
  const items = (await get('/v1/items?kind=component&q=badge')).body.items;
  assert.equal(items[0].install, `${base}/r/new-badge.json`, 'a search result carries its install URL');
});

test('motioncn, the CLI the Hub serves, searches, shows, adds and exports tokens', async () => {
  // the tarball npx runs is the built CLI and its package.json
  const tgz = Buffer.from(await (await fetch(`${base}/cli.tgz`)).arrayBuffer());
  const tar = zlib.gunzipSync(tgz).toString('latin1');
  assert.match(tar, /package\/package\.json/);
  assert.match(tar, /"bin": \{\s*"motioncn": "cli\.js"/);
  assert.ok(tar.includes(fs.readFileSync(path.join(REPO, 'packages/cli/dist/cli.js'), 'latin1')));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motioncn-cli-'));
  const cli = (...a: string[]) =>
    new Promise<string>((ok, no) =>
      execFile(
        process.execPath,
        [path.join(REPO, 'packages/cli/dist/cli.js'), ...a],
        { cwd: dir, env: { ...process.env, MOGA_HUB_URL: base } },
        (e, out, err) => (e ? no(new Error(err || e.message)) : ok(out)),
      ),
    );
  assert.match(await cli('search', 'title'), /^moga\/title-card\s+Title card\s+\(@moga\/title-card@1\.0\.0, MIT\)/m);
  assert.match(await cli('show', 'moga/title-card'), /props:\n {2}title: string/);
  fs.writeFileSync(path.join(dir, 'components.json'), JSON.stringify({ aliases: { components: '@/components' } }));
  fs.mkdirSync(path.join(dir, 'src'));
  const added = await cli('add', 'moga/title-card', '--remotion');
  assert.match(added, /into src[\\/]components: title-card, player-remotion, player, player-react/);
  assert.match(added, /npm i remotion react/);
  for (const f of ['moga/title-card/index.ts', 'moga/title-card/component.ts', 'moga/player.js', 'moga/theme.js', 'moga/react.js', 'moga/remotion.js'])
    assert.ok(fs.existsSync(path.join(dir, 'src/components', f)), f);
  fs.writeFileSync(path.join(dir, 'src/components/moga/player.js'), '// mine');
  assert.match(await cli('add', 'moga/title-card'), /kept as they are .*player\.js/);
  assert.equal(fs.readFileSync(path.join(dir, 'src/components/moga/player.js'), 'utf8'), '// mine');
  await cli('tokens', '--format', 'json', '-o', 'tokens.json');
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8')).md.sys.color.primary.$value);
  await assert.rejects(cli('show', 'moga/nothing'), /no such package/);
});

test('the Hub takes open licences only, so anything on it is free to use outside MOGA; copyleft is said on the item', async () => {
  await assert.rejects(
    registry.run('hub_publish', { tag: 'new-badge', version: '1.0.1', name: 'new-badge', preview: false, license: 'CC-BY-NC-4.0' }, author),
    /license must be one of "MIT"/,
  );
  // a package packed elsewhere is refused by the Hub itself
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  const files = { 'tokens/brand.red.json': enc({ $type: 'color', $value: '#ff0000' }) };
  const hashes = Object.fromEntries(Object.entries(files).map(([k, b]) => [k, crypto.createHash('sha256').update(b).digest('hex')]));
  const bundle = (license: string) =>
    zipPackage(
      {
        format: 1,
        kind: 'bundle',
        name: 'closed-kit',
        version: '1.0.0',
        title: 'Closed',
        description: '',
        license,
        folder: 'Closed',
        items: [{ kind: 'token', name: 'brand.red' }],
        files: hashes,
        hash: contentHash(hashes),
      },
      files,
    );
  const post = (b: Uint8Array) =>
    fetch(`${base}/v1/packages`, { method: 'POST', body: Buffer.from(b), headers: { authorization: 'Bearer secret', 'content-type': 'application/zip' } });
  const refused = await post(bundle('All rights reserved'));
  assert.equal(refused.status, 400);
  assert.match(((await refused.json()) as { error: string }).error, /not one the Hub takes/);
  assert.equal((await post(bundle('CC-BY-SA-4.0'))).status, 201);
  const item = (await get('/r/closed-kit.json')).body;
  assert.equal(item.cssVars.light['brand-red'], '#ff0000', 'a bundle of tokens is an item too');
});

test('motioncn.dev is the same Hub: its registry answers under that name', async () => {
  const http = await import('node:http');
  const get = (p: string) =>
    new Promise<{ status: number; location?: string; body: string }>((ok, no) => {
      const r = http.request(new URL(p, base), { headers: { host: 'motioncn.dev' } }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => ok({ status: res.statusCode!, location: res.headers.location, body }));
      });
      r.on('error', no);
      r.end();
    });
  const reg = JSON.parse((await get('/r/registry.json')).body) as { items: RegistryItem[] };
  assert.ok(reg.items.length > 0);
  assert.ok(JSON.stringify(reg).includes('http://motioncn.dev/'), 'the items name the host they were asked on');
  assert.equal((await get('/v1')).status, 200);
});
