// The web version cannot bundle (no esbuild in a tab): importing a Marketplace package whose components are TypeScript,
// JSX or have imports draws them with the builds the Hub made (ops/hub.ts hubBuilds), and keeps each
// beside its component so it still draws after a reload. Run as the tab does: before anything loads esbuild, Node's
// getBuiltinModule is taken away (ops/components.ts loadEsbuild finds none). The Hub here has its own esbuild.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';

(process as { getBuiltinModule?: unknown }).getBuiltinModule = undefined;
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

const { d1, r2, serve } = await import('../hub/local.ts');
const { registry } = await import('../ops/registry.ts');
const { createContext } = await import('../ops/context.ts');
const { BUILT, canBundle, contentKey, moduleCode } = await import('../ops/components.ts');
const { BUNDLE_PREFIX, MANIFEST, PREFIX, contentHash } = await import('../ops/package-format.ts');
const { tmpProject } = await import('./helpers.ts');

const { server, url: base } = await serve({
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
} as never);
process.env.MOGA_HUB_URL = base;
const requests: string[] = [];
server.on('request', (req) => requests.push(req.url ?? ''));
after(() => server.close());

const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
const enc = (s: string) => new TextEncoder().encode(s);
// a component in TSX that imports its own file: what the web version cannot build
const files: Record<string, Uint8Array> = {
  'ease.ts': enc('export const ease = (t: number): number => t * t;\n'),
  'component.tsx': enc(
    "import { ease } from './ease.ts';\nexport default class extends HTMLElement {\n  renderAt(t: number, p: { size: number }) {\n    this.replaceChildren(<div>{ease(t) * p.size}</div>);\n  }\n}\n",
  ),
  'schema.json': enc(
    JSON.stringify({
      title: 'Beat dot',
      description: 'A dot on the beat',
      properties: { size: { type: 'number', default: 4 } },
    }),
  ),
};

/** Packs files as packing does (packing itself checks the build, which needs esbuild), and publishes it. */
async function publish(kind: 'component' | 'bundle', name: string, broken = false) {
  const prefix = kind === 'component' ? '' : 'components/beat-dot/';
  const own = Object.fromEntries(Object.entries(files).map(([rel, b]) => [prefix + rel, b]));
  if (broken) {
    own['components/broken-dot/schema.json'] = files['schema.json'];
    own['components/broken-dot/component.tsx'] = enc('import missing from "./no-file"; export default missing;');
  }
  const hashes = Object.fromEntries(Object.entries(own).map(([rel, b]) => [rel, sha(b)]));
  const head = {
    format: 1,
    name,
    version: '1.0.0',
    title: name,
    description: 'beats',
    license: 'MIT',
    files: hashes,
    hash: contentHash(hashes),
  };
  const manifest =
    kind === 'component'
      ? { ...head, kind, tag: 'beat-dot' }
      : {
          ...head,
          kind,
          folder: name,
          items: [{ kind: 'component', name: 'beat-dot' }, ...(broken ? [{ kind: 'component', name: 'broken-dot' }] : [])],
        };
  const entries: Record<string, Uint8Array> = {
    [MANIFEST]: enc(JSON.stringify(manifest)),
  };
  for (const [rel, b] of Object.entries(own)) entries[(kind === 'component' ? PREFIX : BUNDLE_PREFIX) + rel] = b;
  const r = await fetch(`${base}/v1/packages`, {
    method: 'POST',
    headers: { authorization: 'Bearer secret' },
    body: zipSync(entries) as unknown as BodyInit,
  });
  assert.ok(r.ok, await r.clone().text());
  return manifest.hash;
}

const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('the tab has no esbuild', () => assert.equal(canBundle(), false));

test('hub_import of a component in TSX with imports works in the web version, and its build is kept beside it', async () => {
  const hash = await publish('component', '@moga/beat-dot');
  const ctx = createContext(tmpProject());
  await run(ctx, 'hub_import', { name: '@moga/beat-dot' });
  assert.ok(requests.includes(`/v1/builds/${hash}`));
  assert.ok(!requests.some((url) => url.startsWith('/v1/stage/')));
  const dir = path.join(ctx.project.dir, 'components', 'beat-dot');
  const kept = path.join(dir, BUILT, `${contentKey(dir)}.js`);
  assert.ok(fs.existsSync(kept), 'its build is kept under the content it was made from');
  assert.match(fs.readFileSync(kept, 'utf8'), /t \* t/);
  assert.equal(moduleCode(ctx.project.dir, 'beat-dot'), fs.readFileSync(kept, 'utf8'));
  // imported under another tag, the same build goes with it
  await run(ctx, 'hub_import', { name: '@moga/beat-dot', as: 'beat-two' });
  const two = path.join(ctx.project.dir, 'components', 'beat-two');
  assert.ok(fs.existsSync(path.join(two, BUILT, `${contentKey(two)}.js`)));
});

test('hub_import of a bundle, whole or one item, brings its TSX components in in the web version', async () => {
  await publish('bundle', 'beat-kit');
  const whole = createContext(tmpProject());
  await run(whole, 'hub_import', { name: 'beat-kit' });
  const dir = path.join(whole.project.dir, 'components', 'beat-dot');
  assert.ok(fs.existsSync(path.join(dir, BUILT, `${contentKey(dir)}.js`)));
  const one = createContext(tmpProject());
  await run(one, 'hub_import', {
    name: 'beat-kit',
    items: ['component:beat-dot'],
  });
  assert.match(moduleCode(one.project.dir, 'beat-dot'), /t \* t/);
});

test('a failed build leaves its siblings available and a mismatched package cannot supply modules', async () => {
  const { readBuilds, modulesOf } = await import('../core/component-builds.ts');
  const hash = await publish('bundle', '@moga/mixed-dots', true);
  const legacy = await (await fetch(`${base}/v1/stage/${hash}`)).json();
  assert.ok(legacy.items[0].doc.components['beat-dot'].code);
  assert.match(legacy.items[1].error, /no-file/);
  const raw = await (await fetch(`${base}/v1/builds/${hash}`)).json();
  const built = readBuilds(raw, hash);
  assert.deepEqual(Object.keys(modulesOf(built)!), ['beat-dot']);
  assert.match(built.items.find((i) => i.tag === 'broken-dot')?.error ?? '', /no-file/);
  assert.throws(() => readBuilds(raw, 'sha256-' + '0'.repeat(64)), /Invalid component builds/);
  assert.throws(() => readBuilds({ ...built, format: 3 }, hash), /Invalid component builds/);
});
