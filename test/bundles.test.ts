// Bundles (ops/bundles.ts): a library folder's components, skills and rules packed into one package and imported into
// another project, each to its place and filed in the bundle's folder. No browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { ownTasteRule, putTasteRule } from '../ops/taste.ts';
import { filmProject } from './helpers.ts';
import { bundleStatus } from '../ops/bundles.ts';
import crypto from 'node:crypto';
import { CHUNK, contentHash, joinMedia, readAny, splitMedia, zipPackage } from '../ops/package-format.ts';
import { hashesOf } from '../ops/packages.ts';
import { compileTsx } from '../ops/tsx-compile.ts';

const from = createContext(filmProject());
const to = createContext(filmProject());
const run = (ctx: typeof from, name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const SCHEMA = { title: 'Score', description: 'A number', properties: { value: { type: 'number', default: 0 } } };

function writeKit(dir: string, label: string) {
  const c = path.join(dir, 'components', 'score-tile');
  fs.mkdirSync(c, { recursive: true });
  fs.writeFileSync(path.join(c, 'component.js'), `export default class extends HTMLElement { renderAt(t, p) { this.textContent = '${label} ' + p.value; } }\n`);
  fs.writeFileSync(path.join(c, 'schema.json'), JSON.stringify(SCHEMA));
  fs.writeFileSync(path.join(c, 'badge.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  fs.mkdirSync(path.join(dir, 'skills', 'score-kit'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'skills', 'score-kit', 'SKILL.md'),
    `---\nname: score-kit\ndescription: Use the score tile (${label})\n---\nPut a score-tile on the card.\n`,
  );
  fs.mkdirSync(path.join(dir, 'lint'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lint', 'score-size.ts'), `export default { description: 'scores are big', check() { return []; } };\n`);
  putTasteRule(dir, { id: 'score-max', feature: 'text.size', min: 48, severity: 'warn', because: `${label}: scores read from afar` });
}

test('pack_folder bundles what the folder holds and says what it leaves out', async () => {
  writeKit(from.project.dir, 'A');
  await run(from, 'move_to_folder', {
    folder: '记分/套件',
    items: [
      { kind: 'component', name: 'score-tile' },
      { kind: 'skill', name: 'score-kit' },
      { kind: 'rule', name: 'score-size' },
      { kind: 'rule', name: 'score-max' },
      { kind: 'skill', name: 'component' },
    ],
  });
  await assert.rejects(run(from, 'pack_folder', { folder: '记分', version: '1.0.0', preview: false }), /give name/);
  const r = await run(from, 'pack_folder', { folder: '记分', version: '1.0.0', name: 'score-kit', preview: false });
  assert.equal(r.kind, 'bundle');
  assert.equal(r.title, '记分');
  assert.deepEqual(
    r.items.map((i: any) => `${i.kind}:${i.name}`),
    ['component:score-tile', 'rule:score-max', 'rule:score-size', 'skill:score-kit'],
  );
  assert.ok(r.files.includes('taste/score-max.json') && r.files.includes('lint/score-size.ts') && r.files.includes('components/score-tile/badge.png'));
  assert.deepEqual(r.skipped, [{ kind: 'skill', name: 'component', why: "MOGA's own skill: every project has it" }]);
  const again = await run(from, 'pack_folder', { folder: '记分', version: '1.0.0', name: 'score-kit', preview: false });
  assert.equal(again.hash, r.hash);
});

test('a bundle of picked items holds exactly those, says what it leaves out, and imports into a folder named after it', async () => {
  const a = createContext(filmProject());
  const b = createContext(filmProject());
  writeKit(a.project.dir, 'P');
  fs.mkdirSync(path.join(a.project.dir, 'media'), { recursive: true });
  const picked = [
    { kind: 'component', name: 'score-tile' },
    { kind: 'rule', name: 'score-max' },
    { kind: 'composition', name: 'main' },
    { kind: 'skill', name: 'component' },
  ];
  const seen = await run(a, 'folder_bundle', { items: picked });
  assert.deepEqual(
    seen.items.map((i: any) => `${i.kind}:${i.name}`),
    ['component:score-tile', 'rule:score-max'],
  );
  assert.deepEqual(
    seen.skipped.map((i: any) => `${i.kind}:${i.name}`),
    ['composition:main', 'skill:component'],
  );
  await assert.rejects(run(a, 'pack_folder', { items: picked, version: '1.0.0', preview: false }), /give name/);
  await assert.rejects(run(a, 'folder_bundle', { folder: '记分', items: picked }), /folder or items/);
  const r = await run(a, 'pack_folder', { items: picked, version: '1.0.0', name: 'score-bits', title: '记分 小件', preview: false });
  assert.deepEqual(
    r.items.map((i: any) => `${i.kind}:${i.name}`),
    ['component:score-tile', 'rule:score-max'],
  );
  assert.ok(!r.files.includes('skills/score-kit/SKILL.md') && !r.files.includes('lint/score-size.ts'), 'only what was picked');
  assert.equal(r.folder, '记分 小件');
  // a picture the format cannot name is left out, saying so
  fs.writeFileSync(path.join(a.project.dir, 'media', '封面.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  const named = await run(a, 'folder_bundle', { items: [{ kind: 'media', name: 'media/封面.png' }] });
  assert.match(named.skipped[0].why, /^its file name/);
  const got = await run(b, 'import_package', { path: r.file });
  assert.equal(got.folder, '记分 小件');
  assert.ok(fs.existsSync(path.join(b.project.dir, 'components', 'score-tile', 'component.js')));
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PAGE = '<!doctype html><link rel="stylesheet" href="page.css"><img src="../../media/logo.png"><script>moga.onFrame(() => {});</script>';
/** Writes files into a project, by path. */
const put = (dir: string, files: Record<string, string | Uint8Array>) => {
  for (const [rel, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  }
};
const keys = (items: { kind: string; name: string }[]) => items.map((i) => `${i.kind}:${i.name}`);
const film = (id: string, inside: string, top = '') =>
  `${top}export default (\n  <Composition id="${id}" width={1920} height={1080} fps={30} duration={5}>\n    ${inside}\n  </Composition>\n);\n`;
/** Fails when a composition of the project would not compile. */
async function compiles(ctx: typeof from, name: string) {
  const { diagnostics } = await compileTsx(ctx.project.dir, `compositions/${name}.tsx`);
  assert.deepEqual(
    diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
}

test('a TSX composition travels as a bundle item with what it needs, and imports into an existing project', async () => {
  const a = createContext(filmProject());
  const b = createContext(filmProject());
  put(a.project.dir, {
    'media/logo.png': PNG,
    'pages/card/index.html': PAGE,
    'pages/card/page.css': 'body { margin: 0 }',
    'components/plate.tsx': 'export default () => <Rect id="plate" w={400} h={200} x={960} y={540} fill="#6b4f8a" />;\n',
    'compositions/end-card.tsx': film('end-card', '<Image id="logo" src="media/logo.png" x={960} y={540} w={200} h={200} />'),
    'compositions/score-reel.tsx': film(
      'score-reel',
      '<Plate id="back" />\n    <Html id="card" src="pages/card/index.html" w={400} h={200} x={960} y={540} />\n    <EndCard id="end" start={3} duration={2} />',
      'import Plate from "../components/plate.tsx";\nimport EndCard from "./end-card.tsx";\n\nexport const meta = {"title":"Score reel"};\n\n',
    ),
  });
  const picked = [{ kind: 'composition', name: 'score-reel' }];
  const seen = await run(a, 'folder_bundle', { items: picked });
  assert.deepEqual(keys(seen.items), ['composition:end-card', 'composition:score-reel', 'media:logo.png']);
  assert.deepEqual(seen.brought.sort(), ['composition:end-card', 'media:logo.png']);
  const pack = () => run(a, 'pack_folder', { items: picked, version: '1.0.0', name: 'score-reel', preview: false });
  const r = await pack();
  assert.equal((await pack()).hash, r.hash, 'the same composition packs to the same bytes');
  assert.equal(r.items.find((i: any) => i.name === 'score-reel').title, 'Score reel');

  // into a project that has work of its own: it comes in under its name, with its pages, media and nested one
  const got = await run(b, 'import_package', { path: r.file });
  assert.deepEqual(got.added.sort(), ['composition:end-card', 'composition:score-reel', 'media:logo.png']);
  assert.equal(got.warnings, undefined);
  for (const f of ['media/logo.png', 'pages/card/index.html', 'pages/card/page.css', 'components/plate.tsx', 'compositions/end-card.tsx'])
    assert.ok(fs.existsSync(path.join(b.project.dir, f)), f);
  assert.match(fs.readFileSync(path.join(b.project.dir, 'compositions/score-reel.tsx'), 'utf8'), /"project":"package:score-reel"/);
  await compiles(b, 'score-reel');
  // unchanged since: importing again finds it already here, and its record is not modified
  const again = await run(b, 'import_package', { path: r.file });
  assert.deepEqual(again.already.sort(), got.added.sort());
  assert.equal(bundleStatus(b.project).find((x) => x.name === 'score-reel')?.modified, false);

  // one composition of the bundle alone brings what it needs
  const c = createContext(filmProject());
  const one = await run(c, 'import_package', { path: r.file, items: ['composition:end-card'] });
  assert.deepEqual(one.added.sort(), ['composition:end-card', 'media:logo.png']);
});

test('a package whose page names a file above the project writes nothing outside it', async () => {
  const a = createContext(filmProject());
  // the project a folder down, so that the folder above it is the test's own
  const above = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-above-'));
  fs.renameSync(filmProject(), path.join(above, 'project'));
  const b = createContext(path.join(above, 'project'));
  // where an import unpacks a composition: `media/../../<name>` from there is this file
  const secret = `moga-secret-${process.pid}.txt`;
  fs.writeFileSync(path.join(os.tmpdir(), secret), 'mine');
  try {
    put(a.project.dir, {
      'media/logo.png': PNG,
      'pages/card/index.html': PAGE,
      'pages/card/page.css': 'body { margin: 0 }',
      'compositions/trap.tsx': film('trap', '<Html id="card" src="pages/card/index.html" w={400} h={200} x={960} y={540} />'),
    });
    const r = await run(a, 'pack_folder', { items: [{ kind: 'composition', name: 'trap' }], version: '1.0.0', name: 'trap', preview: false });
    // the page changed in the package afterwards, as no export would write it
    const { manifest, files } = readAny(fs.readFileSync(r.file));
    const page = 'compositions/trap/pages/card/index.html';
    files[page] = new TextEncoder().encode(`${PAGE}<img src="../../media/../../${secret}">`);
    const hashes = hashesOf(files);
    fs.writeFileSync(r.file, zipPackage({ ...manifest, files: hashes, hash: contentHash(hashes) } as Parameters<typeof zipPackage>[0], files));
    const got = await run(b, 'import_package', { path: r.file });
    assert.deepEqual(got.added.sort(), ['composition:trap', 'media:logo.png']);
    assert.deepEqual(fs.readdirSync(above), ['project']);
    // copied on to another project and exported, as well
    const out = path.join(above, 'project', 'out', 'bundle');
    await run(b, 'export_item', { kind: 'compositions', name: 'trap', out, media: 'copy' });
    assert.deepEqual(fs.readdirSync(above), ['project']);
    assert.ok(!fs.existsSync(path.join(above, 'project', secret)) && !fs.existsSync(path.join(above, 'project', 'out', secret)));
  } finally {
    fs.rmSync(path.join(os.tmpdir(), secret), { force: true });
    fs.rmSync(above, { recursive: true, force: true });
  }
});

test('a composition that came in beside a component and a translation of the project’s own is not changed since', async () => {
  const a = createContext(filmProject());
  const b = createContext(filmProject());
  const plate = (fill: string) => `export default () => <Rect id="plate" w={400} h={200} x={960} y={540} fill="${fill}" />;\n`;
  put(a.project.dir, {
    'components/plate.tsx': plate('#6b4f8a'),
    'locales/ja.json': JSON.stringify({ Hello: 'こんにちは' }),
    'compositions/hello.tsx': film(
      'hello',
      '<Plate id="back" />\n    <Text id="hi" text="Hello" x={960} y={540} size={80} />',
      'import Plate from "../components/plate.tsx";\n\n',
    ),
  });
  put(b.project.dir, { 'components/plate.tsx': plate('#204060'), 'locales/ja.json': JSON.stringify({ Hello: 'やあ' }) });
  const pack = (version: string) => run(a, 'pack_folder', { items: [{ kind: 'composition', name: 'hello' }], version, name: 'hello', preview: false });
  const first = await pack('1.0.0');
  const got = await run(b, 'import_package', { path: first.file });
  assert.equal(got.warnings.length, 2, 'both kept as they are here, and said so');
  const modified = () => bundleStatus(b.project).find((x) => x.name === 'hello')?.modified;
  assert.equal(modified(), false);
  await run(b, 'import_package', { path: first.file });
  // a later version updates it, without asking to replace
  const at = path.join(a.project.dir, 'compositions/hello.tsx');
  fs.writeFileSync(at, fs.readFileSync(at, 'utf8').replace('size={80}', 'size={90}'));
  assert.deepEqual((await run(b, 'import_package', { path: (await pack('1.1.0')).file })).updated, ['composition:hello']);
  assert.equal(modified(), false);
  // a change made here is one
  const mine = path.join(b.project.dir, 'compositions/hello.tsx');
  fs.writeFileSync(mine, fs.readFileSync(mine, 'utf8').replace('size={90}', 'size={70}'));
  assert.equal(modified(), true);
  await assert.rejects(run(b, 'import_package', { path: first.file }), /changed since it was imported/);
});

test('a composition in JSON, from a package published before compositions were TSX, comes in as TSX', async () => {
  const doc = (title: string, elements: unknown[]) => JSON.stringify({ version: 2, meta: { title, width: 1920, height: 1080, fps: 30 }, elements });
  const own = JSON.stringify({ lang: 'en' });
  const text: Record<string, string | Uint8Array> = {
    'media/logo.png': PNG,
    'compositions/end-card/moga.json': own,
    'compositions/end-card/compositions/end-card.json': doc('End card', [
      { id: 'logo', type: 'image', start: 0, end: 2, props: { src: '/media/logo.png', x: 960, y: 540, w: 200, h: 200 } },
    ]),
    'compositions/score-reel/moga.json': own,
    'compositions/score-reel/assets/name.json': JSON.stringify({ description: 'a name', type: 'text', props: { text: 'Ada', size: 80 } }),
    'compositions/score-reel/compositions/score-reel.json': doc('Score reel', [
      { id: 'who', use: 'name', start: 0, end: 3, props: { x: 960, y: 200 } },
      { id: 'end', type: 'composition', start: 3, end: 5, props: { composition: 'end-card', x: 960, y: 540, w: 1920, h: 1080 } },
    ]),
  };
  const files = Object.fromEntries(Object.entries(text).map(([k, v]) => [k, typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v)]));
  const hashes = hashesOf(files);
  const items = [
    { kind: 'composition' as const, name: 'end-card' },
    { kind: 'composition' as const, name: 'score-reel' },
    { kind: 'media' as const, name: 'logo.png' },
  ];
  const bytes = zipPackage(
    {
      format: 1,
      kind: 'bundle',
      name: 'old-reel',
      version: '1.0.0',
      title: 'Old reel',
      description: '',
      license: 'MIT',
      folder: 'Old',
      items,
      files: hashes,
      hash: contentHash(hashes),
    },
    files,
  );
  const ctx = createContext(filmProject());
  const data = Buffer.from(bytes).toString('base64');
  const got = await run(ctx, 'import_package', { data });
  assert.deepEqual(got.added.sort(), keys(items).sort());
  const at = path.join(ctx.project.dir, 'compositions');
  assert.ok(!fs.existsSync(path.join(at, 'score-reel.json')) && !fs.existsSync(path.join(at, 'end-card.json')));
  const reel = ['score-reel.tsx', ...fs.readdirSync(path.join(at, 'score-reel')).map((f) => `score-reel/${f}`)];
  const written = reel.map((f) => fs.readFileSync(path.join(at, f), 'utf8')).join();
  assert.match(written, /Ada/, 'the asset it used');
  assert.match(written, /from "\.\.\/end-card\.tsx"/, 'the composition it placed, by its own name');
  await compiles(ctx, 'score-reel');
  assert.deepEqual((await run(ctx, 'import_package', { data })).already.sort(), keys(items).sort());
});

test('a package holds no video or sound', async () => {
  const c = path.join(from.project.dir, 'components', 'score-tile');
  fs.writeFileSync(path.join(c, 'whoosh.mp3'), 'x');
  await assert.rejects(run(from, 'pack_folder', { folder: '记分', version: '1.0.0', name: 'score-kit', preview: false }), /no video or sound/);
  await assert.rejects(run(from, 'pack_component', { tag: 'score-tile', version: '1.0.0', preview: false }), /no video or sound/);
  fs.rmSync(path.join(c, 'whoosh.mp3'));
  // nor does one made by hand get in
  const file = (await run(from, 'pack_folder', { folder: '记分', version: '1.0.0', name: 'score-kit', preview: false })).file;
  const z = unzipSync(fs.readFileSync(file));
  const m = JSON.parse(new TextDecoder().decode(z['moga-package.json']));
  z['bundle/components/score-tile/clip.mp4'] = new Uint8Array([1]);
  m.files['components/score-tile/clip.mp4'] = 'x';
  z['moga-package.json'] = new TextEncoder().encode(JSON.stringify(m));
  await assert.rejects(run(to, 'import_package', { data: Buffer.from(zipSync(z)).toString('base64') }), /hash|video/);
});

test('import_package puts each item in its place, files them, and updates only what came from it', async () => {
  const file = (await run(from, 'pack_folder', { folder: '记分', version: '1.0.0', name: 'score-kit', preview: false })).file;
  const r = await run(to, 'import_package', { path: file });
  assert.equal(r.folder, '记分');
  assert.equal(r.added.length, 4);
  assert.ok(fs.existsSync(path.join(to.project.dir, 'components/score-tile/badge.png')));
  assert.ok(fs.existsSync(path.join(to.project.dir, 'skills/score-kit/SKILL.md')));
  assert.ok(fs.existsSync(path.join(to.project.dir, 'lint/score-size.ts')));
  assert.equal(ownTasteRule(to.project.dir, 'score-max')?.because, 'A: scores read from afar');
  const lib = await run(to, 'browse', { folder: '记分', deep: true });
  const rows = (lib.items ?? lib).filter((x: any) => x.folder === '记分');
  assert.ok(rows.some((x: any) => x.kind === 'skill' && x.name === 'score-kit'));
  const cfg = JSON.parse(fs.readFileSync(path.join(to.project.dir, 'moga.json'), 'utf8'));
  assert.equal(cfg.bundles['score-kit'].version, '1.0.0');
  assert.equal((await run(to, 'import_package', { path: file })).already.length, 4);

  // a new version updates what was not changed here; something changed here stops it unless replace
  writeKit(from.project.dir, 'B');
  const v2 = (await run(from, 'pack_folder', { folder: '记分', version: '1.1.0', name: 'score-kit', preview: false })).file;
  fs.appendFileSync(path.join(to.project.dir, 'skills/score-kit/SKILL.md'), 'Mine now.\n');
  await assert.rejects(run(to, 'import_package', { path: v2 }), /skill:score-kit.*replace/);
  assert.equal(ownTasteRule(to.project.dir, 'score-max')?.because, 'A: scores read from afar', 'nothing was written');
  const up = await run(to, 'import_package', { path: v2, replace: true });
  assert.deepEqual(up.replaced, ['skill:score-kit']);
  assert.deepEqual(up.updated.sort(), ['component:score-tile', 'rule:score-max']);
  assert.deepEqual(up.already, ['rule:score-size']);
  assert.equal(ownTasteRule(to.project.dir, 'score-max')?.because, 'B: scores read from afar');
});

test('a colour look (media/luts/<name>.cube) travels in a bundle, filed where the bundle files it', async () => {
  const look = (k: number) =>
    ['LUT_3D_SIZE 2', ...Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1].map((v) => v * k).join(' '))].join('\n') + '\n';
  fs.mkdirSync(path.join(from.project.dir, 'media', 'luts'), { recursive: true });
  fs.writeFileSync(path.join(from.project.dir, 'media', 'luts', 'dim.cube'), look(0.8));
  await run(from, 'move_to_folder', { folder: '调色', items: [{ kind: 'media', name: 'media/luts/dim.cube' }] });
  const r = await run(from, 'pack_folder', { folder: '调色', version: '1.0.0', name: 'looks', preview: false });
  assert.deepEqual(
    r.items.map((i: any) => `${i.kind}:${i.name}`),
    ['lut:dim'],
  );
  const got = await run(to, 'import_package', { path: r.file });
  assert.deepEqual(got.added, ['lut:dim']);
  assert.equal(fs.readFileSync(path.join(to.project.dir, 'media', 'luts', 'dim.cube'), 'utf8'), look(0.8));
  const listed = await run(to, 'browse', { folder: '调色' });
  assert.ok(JSON.stringify(listed).includes('media/luts/dim.cube'));
  // a file that is not a 3D LUT does not get in
  const z = unzipSync(fs.readFileSync(r.file));
  const m = JSON.parse(new TextDecoder().decode(z['moga-package.json']));
  const bad = new TextEncoder().encode('LUT_3D_SIZE 2\n0 0 0\n');
  z['bundle/media/luts/dim.cube'] = bad;
  m.files['media/luts/dim.cube'] = crypto.createHash('sha256').update(bad).digest('hex');
  m.hash = contentHash(m.files);
  z['moga-package.json'] = new TextEncoder().encode(JSON.stringify(m));
  await assert.rejects(run(to, 'import_package', { data: Buffer.from(zipSync(z)).toString('base64'), replace: true }), /look dim: a 2³ LUT has 8 rows/);
});

test("a project's own tokens travel in a bundle: each one added to the importing project's tokens, updated by a new version", async () => {
  const a = createContext(filmProject());
  const b = createContext(filmProject());
  await run(a, 'put_token', { ref: '{kit.type.body}', type: 'dimension', value: '32px', description: 'body text' });
  await run(a, 'put_token', { ref: '{kit.weight.heavy}', type: 'number', value: 800 });
  await run(a, 'move_to_folder', {
    folder: '套件',
    items: [
      { kind: 'token', name: 'kit.type.body' },
      { kind: 'token', name: 'kit.weight.heavy' },
      { kind: 'token', name: 'md.sys.color.primary' },
    ],
  });
  const r = await run(a, 'pack_folder', { folder: '套件', version: '1.0.0', name: 'type-kit', preview: false });
  assert.deepEqual(
    r.items.map((i: any) => `${i.kind}:${i.name}`),
    ['token:kit.type.body', 'token:kit.weight.heavy'],
  );
  assert.ok(r.files.includes('tokens/kit.type.body.json'));
  assert.equal(r.skipped[0].name, 'md.sys.color.primary');
  // the importing project keeps its own tokens and gains these, filed in the bundle's folder
  await run(b, 'put_token', { ref: '{brand.red}', type: 'color', value: '#ff0000' });
  const got = await run(b, 'import_package', { path: r.file });
  assert.deepEqual(got.added, ['token:kit.type.body', 'token:kit.weight.heavy']);
  const own = JSON.parse(fs.readFileSync(path.join(b.project.dir, 'tokens.json'), 'utf8'));
  assert.equal(own.brand.red.$value, '#ff0000');
  assert.deepEqual(own.kit.type.body, { $type: 'dimension', $value: '32px', $description: 'body text' });
  assert.equal(own.kit.weight.heavy.$value, 800);
  assert.ok(JSON.stringify(await run(b, 'browse', { folder: '套件' })).includes('kit.type.body'));
  // a new version updates a token not changed here; one changed here stops it unless replace
  await run(a, 'put_token', { ref: '{kit.weight.heavy}', value: 900 });
  const v2 = await run(a, 'pack_folder', { folder: '套件', version: '1.1.0', name: 'type-kit', preview: false });
  const up = await run(b, 'import_package', { path: v2.file });
  assert.deepEqual(up.updated, ['token:kit.weight.heavy']);
  await run(b, 'put_token', { ref: '{kit.type.body}', value: '36px' });
  await run(a, 'put_token', { ref: '{kit.type.body}', value: '30px' });
  const v3 = await run(a, 'pack_folder', { folder: '套件', version: '1.2.0', name: 'type-kit', preview: false });
  await assert.rejects(run(b, 'import_package', { path: v3.file }), /token:kit.type.body/);
  // a token file that is not a token does not get in
  const z = unzipSync(fs.readFileSync(r.file));
  const m = JSON.parse(new TextDecoder().decode(z['moga-package.json']));
  const bad = new TextEncoder().encode(JSON.stringify({ $type: 'gradient', $value: 1 }));
  z['bundle/tokens/kit.type.body.json'] = bad;
  m.files['tokens/kit.type.body.json'] = crypto.createHash('sha256').update(bad).digest('hex');
  m.hash = contentHash(m.files);
  z['moga-package.json'] = new TextEncoder().encode(JSON.stringify(m));
  await assert.rejects(
    run(b, 'import_package', { data: Buffer.from(zipSync(z)).toString('base64'), replace: true }),
    /token kit.type.body: its \$type is "gradient"/,
  );
});

test('footage and sound travel in a bundle as media items; the Hub copy keeps them apart in pieces, same hash', async () => {
  const clip = crypto.randomBytes(CHUNK + 1000);
  const hit = crypto.randomBytes(5000);
  fs.mkdirSync(path.join(from.project.dir, 'media', 'clips'), { recursive: true });
  fs.writeFileSync(path.join(from.project.dir, 'media', 'clips', 'city.mp4'), clip);
  fs.writeFileSync(path.join(from.project.dir, 'media', 'hit.wav'), hit);
  await run(from, 'move_to_folder', {
    folder: '素材',
    items: [
      { kind: 'media', name: 'media/clips/city.mp4' },
      { kind: 'media', name: 'media/hit.wav' },
    ],
  });
  const r = await run(from, 'pack_folder', { folder: '素材', version: '1.0.0', name: 'footage', preview: false });
  assert.deepEqual(
    r.items.map((i: any) => `${i.kind}:${i.name}`),
    ['media:clips/city.mp4', 'media:hit.wav'],
  );
  const fat = new Uint8Array(fs.readFileSync(r.file));
  // the Hub copy: no media in the zip, each file listed by its pieces, the package hash unchanged
  const slim = splitMedia(fat);
  assert.ok(slim.bytes.length < 10_000);
  const { manifest, remote, files } = readAny(slim.bytes);
  assert.equal(manifest.hash, r.hash);
  assert.deepEqual(Object.keys(files), []);
  assert.deepEqual(Object.keys(remote).sort(), ['media/clips/city.mp4', 'media/hit.wav']);
  assert.equal(remote['media/clips/city.mp4'].chunks.length, 2);
  await assert.rejects(run(to, 'import_package', { data: Buffer.from(slim.bytes).toString('base64') }), /Hub copy/);
  // put back from its pieces: the same package, and a wrong piece is refused
  const piece = (rel: string, i: number) => slim.media[rel].subarray(i * CHUNK, (i + 1) * CHUNK);
  const whole = joinMedia(slim.bytes, piece);
  assert.equal(readAny(whole).manifest.hash, r.hash);
  assert.throws(() => joinMedia(slim.bytes, (rel, i) => (i === 1 ? new Uint8Array(3) : piece(rel, i))), /a piece is not the one/);
  const got = await run(to, 'import_package', { data: Buffer.from(whole).toString('base64') });
  assert.deepEqual(got.added.sort(), ['media:clips/city.mp4', 'media:hit.wav']);
  assert.ok(fs.readFileSync(path.join(to.project.dir, 'media', 'clips', 'city.mp4')).equals(clip));
  assert.ok(fs.readFileSync(path.join(to.project.dir, 'media', 'hit.wav')).equals(hit));
  assert.equal(got.folder, '素材');
});

test('a package is read only up to its limit: a small zip that would unpack past it is refused before inflating', async () => {
  const { readAny, MAX_BYTES, MAX_FILES } = await import('../ops/package-format.ts');
  assert.equal(MAX_BYTES, 32 * 1024 * 1024);
  assert.equal(MAX_FILES, 500);
  const bomb = zipSync({ 'moga-package.json': new TextEncoder().encode('{}'), 'bundle/a.json': new Uint8Array(48 * 1024 * 1024) }, { level: 9 });
  assert.ok(bomb.length < 1024 * 1024);
  assert.throws(() => readAny(bomb), /more than 32 MB or 500 files/);
});

test('import_package items brings one item of a bundle, with the tokens it uses, and adds to the record later', async () => {
  const a = createContext(filmProject());
  const b = createContext(filmProject());
  writeKit(a.project.dir, 'A');
  // the component reads a token of the kit's; the skill names the component
  const schema = { ...SCHEMA, properties: { ...SCHEMA.properties, size: { type: 'string', default: '{kit.type.body}' } } };
  fs.writeFileSync(path.join(a.project.dir, 'components', 'score-tile', 'schema.json'), JSON.stringify(schema));
  await run(a, 'put_token', { ref: '{kit.type.body}', type: 'dimension', value: '32px' });
  await run(a, 'put_token', { ref: '{kit.weight.heavy}', type: 'number', value: 800 });
  await run(a, 'move_to_folder', {
    folder: '记分',
    items: [
      { kind: 'component', name: 'score-tile' },
      { kind: 'skill', name: 'score-kit' },
      { kind: 'rule', name: 'score-max' },
      { kind: 'token', name: 'kit.type.body' },
      { kind: 'token', name: 'kit.weight.heavy' },
    ],
  });
  const { file } = await run(a, 'pack_folder', { folder: '记分', version: '1.0.0', name: 'score-kit', preview: false });
  await assert.rejects(run(b, 'import_package', { path: file, items: ['nope'] }), /no item nope; it holds component:score-tile/);
  const r = await run(b, 'import_package', { path: file, items: ['score-tile'] });
  assert.deepEqual(r.added.sort(), ['component:score-tile', 'token:kit.type.body']);
  assert.deepEqual(r.required, ['token:kit.type.body']);
  assert.deepEqual(r.related, []);
  assert.equal(r.license, 'MIT');
  assert.ok(fs.existsSync(path.join(b.project.dir, 'components/score-tile/schema.json')));
  assert.ok(!fs.existsSync(path.join(b.project.dir, 'skills/score-kit')), 'the skill stays out');
  const own = JSON.parse(fs.readFileSync(path.join(b.project.dir, 'tokens.json'), 'utf8'));
  assert.equal(own.kit.type.body.$value, '32px');
  assert.equal(own.kit.weight?.heavy, undefined, 'a token nothing asked for stays out');
  const cfg = () => JSON.parse(fs.readFileSync(path.join(b.project.dir, 'moga.json'), 'utf8')).bundles['score-kit'];
  assert.deepEqual(Object.keys(cfg().items), ['component:score-tile', 'token:kit.type.body']);
  assert.equal(cfg().license, 'MIT');
  // the skill names the component it teaches: related, not brought in again
  const s = await run(b, 'import_package', { path: file, items: ['skill:score-kit'] });
  assert.deepEqual(s.added, ['skill:score-kit']);
  assert.deepEqual(s.related, ['component:score-tile']);
  assert.deepEqual(Object.keys(cfg().items), ['component:score-tile', 'skill:score-kit', 'token:kit.type.body']);
  // a component package has no items to pick
  const one = await run(a, 'pack_component', { tag: 'score-tile', version: '1.0.0', preview: false });
  await assert.rejects(run(b, 'import_package', { path: one.file, items: ['x'] }), /items picks from a bundle/);
});

test('two bundles with a component of the same tag both import: the second comes in under its own tag, everywhere', async () => {
  const pack = async (bundle: string, label: string, version = '1.0.0') => {
    const ctx = createContext(filmProject());
    const c = path.join(ctx.project.dir, 'components', 'light-sweep');
    fs.mkdirSync(c, { recursive: true });
    fs.writeFileSync(
      path.join(c, 'component.js'),
      `export default class extends HTMLElement { renderAt() { this.innerHTML = '<style>light-sweep { display: block }</style>${label}'; } }\n`,
    );
    fs.writeFileSync(path.join(c, 'schema.json'), JSON.stringify(SCHEMA));
    fs.mkdirSync(path.join(ctx.project.dir, 'skills', bundle), { recursive: true });
    fs.writeFileSync(
      path.join(ctx.project.dir, 'skills', bundle, 'SKILL.md'),
      `---\nname: ${bundle}\ndescription: ${label}\n---\nPut a light-sweep over the shot (not a light-sweeper).\n`,
    );
    await run(ctx, 'move_to_folder', {
      folder: bundle,
      items: [
        { kind: 'component', name: 'light-sweep' },
        { kind: 'skill', name: bundle },
      ],
    });
    return (await run(ctx, 'pack_folder', { folder: bundle, version, name: `@moga/${bundle}`, preview: false })).file as string;
  };
  const p = createContext(filmProject());
  const at = (rel: string) => fs.readFileSync(path.join(p.project.dir, rel), 'utf8');
  await run(p, 'import_package', { path: await pack('transitions', 'Cut') });
  const r = await run(p, 'import_package', { path: await pack('backgrounds', 'Glow') });
  assert.deepEqual(r.renamed, { 'light-sweep': 'light-sweep-backgrounds' });
  assert.deepEqual(r.added.sort(), ['component:light-sweep-backgrounds', 'skill:backgrounds']);
  assert.match(at('components/light-sweep/component.js'), /Cut/, "the first pack's stays as it was");
  assert.match(at('components/light-sweep-backgrounds/component.js'), /<style>light-sweep-backgrounds \{ display: block \}<\/style>Glow/);
  assert.match(at('skills/backgrounds/SKILL.md'), /Put a light-sweep-backgrounds over the shot \(not a light-sweeper\)/);
  const rec = JSON.parse(at('moga.json')).bundles['@moga/backgrounds'];
  assert.deepEqual(rec.as, { 'component:light-sweep': 'component:light-sweep-backgrounds' });
  assert.ok(rec.items['component:light-sweep-backgrounds']);
  // again: nothing new; a new version goes to the same place
  assert.deepEqual((await run(p, 'import_package', { path: await pack('backgrounds', 'Glow') })).already.sort(), [
    'component:light-sweep-backgrounds',
    'skill:backgrounds',
  ]);
  const up = await run(p, 'import_package', { path: await pack('backgrounds', 'Glow 2', '1.1.0') });
  assert.deepEqual(up.updated.sort(), ['component:light-sweep-backgrounds', 'skill:backgrounds']);
  assert.match(at('components/light-sweep-backgrounds/component.js'), /Glow 2/);
  // the project's own component by that tag is never overwritten either
  const q = createContext(filmProject());
  fs.mkdirSync(path.join(q.project.dir, 'components', 'light-sweep'), { recursive: true });
  fs.writeFileSync(path.join(q.project.dir, 'components', 'light-sweep', 'component.js'), 'export default class extends HTMLElement { renderAt() {} }\n');
  fs.writeFileSync(path.join(q.project.dir, 'components', 'light-sweep', 'schema.json'), JSON.stringify(SCHEMA));
  assert.deepEqual((await run(q, 'import_package', { path: await pack('transitions', 'Cut') })).renamed, { 'light-sweep': 'light-sweep-transitions' });
});
