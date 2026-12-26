// A Hub package opened as a project of its own (the market's "Open in MOGA Studio": app.trymoga.app/?open=<blob>):
// imported as hub_import would, a composition per component framed as its live preview, and the Hub's builds kept
// beside each component under the key the web version looks them up by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listProjects } from '../ops/projects.ts';
import { tmpProject } from './helpers.ts';
import { packSource } from '../ops/source-packages.ts';
import { tsxCompositions } from '../ops/tsx-files.ts';
import { compileTsx } from '../ops/tsx-compile.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const { createContext } = await import('../ops/context.ts');
const { registry } = await import('../ops/registry.ts');
const { BUILT, contentKey, contentKeyOf } = await import('../ops/components.ts');
const { REPO } = await import('../ops/project.ts');

test('contentKeyOf, from files in memory, is contentKey of the same folder on disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-key-'));
  const files: Record<string, string> = {
    'component.tsx': 'a',
    'schema.json': '{}',
    'a/b.ts': 'b',
    'a.ts': 'c',
    'a/z/y.ts': 'd',
    'ab/c.ts': 'e',
    '.build/x.js': 'ignored',
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  const mem = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  assert.equal(contentKeyOf(mem), contentKey(dir));
});

test('a bundle opens as a project: imported, a composition per component, its builds kept', async () => {
  // the transitions pack, packed as the Hub has it
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pack-'));
  fs.cpSync(path.join(REPO, 'examples/transitions'), src, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const packer = createContext(src);
  const packed = (await registry.run(
    'pack_folder',
    { folder: 'transitions', version: '1.0.0', name: '@t/transitions', title: 'Transitions', preview: false },
    packer,
  )) as {
    file: string;
  };
  const bytes = fs.readFileSync(path.resolve(src, packed.file));
  const tags = fs.readdirSync(path.join(src, 'components')).sort();
  const builds = Object.fromEntries(tags.map((t) => [t, `export default class extends HTMLElement { renderAt() {} } // ${t}`]));
  const url = 'https://hub.trymoga.app/v1/blobs/sha256-' + '1'.repeat(64);
  const p = (await registry.run('open_pack', { data: bytes.toString('base64'), url, builds }, packer)) as { id: string; dir: string; name: string };
  assert.equal(p.name, 'Transitions');
  assert.ok(p.dir.startsWith(path.join(process.env.MOGA_HOME!, 'projects')));
  const m = JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8'));
  assert.equal(m.bundles['@t/transitions'].url, url, 'recorded as hub_import records it');
  assert.deepEqual(
    tsxCompositions(p.dir),
    tags.map((t) => `compositions/${t}.tsx`),
  );
  const text = fs.readFileSync(path.join(p.dir, 'compositions/whip-blur.tsx'), 'utf8');
  const preview = (await compileTsx(p.dir, 'compositions/whip-blur.tsx')).composition!;
  assert.deepEqual([preview.width, preview.height, preview.fps, preview.duration], [1920, 1080, 30, 2.4]);
  assert.match(text, /shot-a/);
  assert.match(text, /shot-b/);
  for (const t of tags) assert.ok((await compileTsx(p.dir, `compositions/${t}.tsx`)).composition);
  for (const t of tags) {
    const dir = path.join(p.dir, 'components', t);
    assert.equal(fs.readFileSync(path.join(dir, BUILT, `${contentKey(dir)}.js`), 'utf8'), builds[t], `${t}: its build is kept under its key`);
  }
  // the project opens and lints: its compositions are valid
  const ctx = createContext(p.dir);
  try {
    const lint = (await registry.run('lint', { composition: 'wipe-panels' }, ctx)) as { errors: number };
    assert.equal(lint.errors, 0);
  } finally {
    await ctx.renderer.close();
    await packer.renderer.close();
  }
  // a second time is a second project
  const again = (await registry.run('open_pack', { data: bytes.toString('base64') }, packer)) as { name: string; dir: string };
  assert.equal(path.basename(again.dir), 'Transitions-2');
});

test('open_pack opens a pinned source package with editable compositions and no JSON intermediates', async () => {
  const { bytes, manifest } = packSource(path.join(REPO, 'engine/library/callouts'), {
    name: '@demo/notes',
    version: '1.1.0',
    title: 'Notes',
    description: 'Notes',
  });
  const ctx = createContext(tmpProject());
  const { dir } = (await registry.run('open_pack', { data: Buffer.from(bytes).toString('base64') }, ctx)) as { dir: string };
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  assert.equal(m.packages[manifest.name].hash, manifest.hash);
  assert.deepEqual(
    fs.readdirSync(path.join(dir, 'compositions')).sort(),
    manifest.components.map((t) => t + '.tsx'),
  );
  for (const t of manifest.components) {
    const file = `compositions/${t}.tsx`;
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.ok(text.includes(`from "@demo/notes/${t}.tsx"`));
    assert.ok((await compileTsx(dir, file)).composition);
  }
});

test('a component opens beside a same-named composition with local code and defaults intact', async () => {
  const dir = tmpProject('components');
  const ctx = createContext(dir);
  const tag = 'stat-tile';
  const file = path.join(dir, 'components', tag, 'component.tsx');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('label.textContent = p.label;', 'label.textContent = "EDIT " + p.label;'));
  const schema = path.join(dir, 'components', tag, 'schema.json');
  const raw = JSON.parse(fs.readFileSync(schema, 'utf8'));
  raw.properties.target.default = 5333;
  fs.writeFileSync(schema, JSON.stringify(raw));
  fs.writeFileSync(
    path.join(dir, 'compositions', tag + '.tsx'),
    `export const meta = {"title":"Original"};\n\nexport default <Composition id="${tag}" width={960} height={540} fps={30} duration={2} />;\n`,
  );
  const pack = (await registry.run(
    'pack_folder',
    {
      name: '@demo/collision',
      title: 'Collision',
      version: '1.0.0',
      items: [
        { kind: 'component', name: tag },
        { kind: 'composition', name: tag },
      ],
      preview: false,
    },
    ctx,
  )) as { file: string };
  const copy = (await registry.run('open_pack', { path: path.resolve(dir, pack.file) }, ctx)) as { dir: string };
  const text = (f: string) => fs.readFileSync(path.join(copy.dir, f), 'utf8');
  assert.match(text('compositions/stat-tile.tsx'), /"title":"Original"/);
  assert.match(text('compositions/stat-tile-2.tsx'), /pages\/stat-tile\/index.html/);
  assert.match(text('pages/stat-tile/component.js'), /EDIT /);
  assert.match(text('pages/stat-tile/index.html'), /5333/);
  assert.equal(text('components/stat-tile/component.tsx'), fs.readFileSync(file, 'utf8'));
});

test('a broken source package leaves no partial project or recent entry', async () => {
  const ctx = createContext(tmpProject());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bad-package-'));
  fs.writeFileSync(path.join(dir, 'broken.tsx'), 'export const params = {}; export default function Broken() { return <UnknownElement />; }');
  const { bytes } = packSource(dir, { name: '@demo/broken', title: 'Broken package', version: '1.0.0', description: 'Invalid source' });
  const before = listProjects();
  await assert.rejects(registry.run('open_pack', { data: Buffer.from(bytes).toString('base64') }, ctx), /broken.tsx cannot be opened/);
  fs.writeFileSync(path.join(dir, 'broken.tsx'), 'import Other from "../../../other.tsx";\nexport default function Broken() { return <Other />; }');
  const escape = packSource(dir, { name: '@demo/broken', title: 'Broken package', version: '1.0.1', description: 'Outside import' });
  await assert.rejects(registry.run('open_pack', { data: Buffer.from(escape.bytes).toString('base64') }, ctx), /outside its package/);
  assert.deepEqual(listProjects(), before);
  assert.ok(!fs.existsSync(path.join(process.env.MOGA_HOME!, 'projects', 'Broken package')));
});

test('opening a stock 0.x component pins its native definition and retains the original', async () => {
  const dir = tmpProject('components');
  const ctx = createContext(dir);
  const pack = (await registry.run('pack_component', { tag: 'stat-tile', name: '@demo/stat', version: '1.0.0', preview: false }, ctx)) as { file: string };
  const copy = (await registry.run('open_pack', { path: path.resolve(dir, pack.file) }, ctx)) as { dir: string };
  const read = (rel: string) => fs.readFileSync(path.join(copy.dir, rel), 'utf8');
  assert.match(read('compositions/stat-tile.tsx'), /import StatTile from "@moga\/components\/stat-tile\.tsx"/);
  assert.ok(read('packages/@moga/components/stat-tile.tsx'));
  assert.equal(read('components/stat-tile/component.tsx'), fs.readFileSync(path.join(dir, 'components/stat-tile/component.tsx'), 'utf8'));
  assert.deepEqual(fs.readdirSync(path.join(copy.dir, 'compositions')), ['stat-tile.tsx']);
});
