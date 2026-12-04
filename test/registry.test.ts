// The Hub as a shadcn registry (hub/registry.ts) and the player it ships (packages/player, scripts/player-package.ts):
// against the Worker in this process on an in-memory database and bucket, as test/hub.test.ts runs it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { npmImports, plainImports, type RegistryItem } from '../hub/registry.ts';
import { PLAYER_FILES } from '../packages/player/dist/files.gen.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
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
  assert.deepEqual(urls.sort(), ['/r/moga/title-card.json', '/r/new-badge.json', '/r/player.json']);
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

test('the player item ships the built player and its theme preset; unknown items are 404', async () => {
  const { body } = (await get('/r/player.json')) as { body: RegistryItem };
  assert.deepEqual(
    body.files.map((f) => f.target).sort(),
    Object.keys(PLAYER_FILES)
      .map((f) => `@components/moga/${f}`)
      .sort(),
  );
  const player = body.files.find((f) => f.path === 'moga/player.js')!.content!;
  assert.match(player, /export \{[^}]*defineMotion/);
  assert.doesNotMatch(player, /md\.sys\.color\./, 'no colours in the player: they are the preset’s');
  assert.match(body.files.find((f) => f.path === 'moga/theme.js')!.content!, /md\.sys\.color\.primary/);
  assert.equal((await get('/r/moga/nothing.json')).status, 404);
  assert.equal((await get('/r/moga/title-card/other.json')).status, 404);
});
