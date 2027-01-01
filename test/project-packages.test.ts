// Project packages (ops/project-package.ts, kind "project"): a whole project packed for MOGA Hub's market, published,
// found with hub_search kind project, and opened as a new project, never merged into one. Against the Hub running in
// this process (hub/local.ts). No network beyond this computer, no browser.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { contentHash, readAny, readPackage, sha, zipPackage, type ProjectManifest } from '../ops/package-format.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { tsxNames } from '../ops/tsx-list.ts';
import { tmpProject } from './helpers.ts';
import { checkGrain, picture, shaderFiles } from './shader-files.ts';
import { grainPreview, grainPng } from './shader-preview.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

/** The sample project with what a project package leaves out added: a chat, a render, judgements, unused footage and a
 * linked codebase on this computer. */
function sample(ctx = createContext(tmpProject('sample'))) {
  const d = ctx.project.dir;
  for (const [rel, text] of [
    ['chats/c1.json', '{}'],
    ['history/commits.jsonl', ''],
    [`.branches/objects/${'a'.repeat(64)}.txt`, 'private draft'],
    ['out/promo.mp4', 'x'],
    ['library/examples/e1.json', '{}'],
    ['library/folders.json', '{"folders":[]}'],
    ['media/unused.mp4', 'not used'],
    ['notes.psd', 'x'],
  ]) {
    fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
    fs.writeFileSync(path.join(d, rel), text);
  }
  const m = JSON.parse(fs.readFileSync(path.join(d, 'moga.json'), 'utf8'));
  fs.writeFileSync(path.join(d, 'moga.json'), JSON.stringify({ ...m, codebases: [{ name: 'app', path: '/Users/someone/app' }] }));
  return ctx;
}

test("a project package carries its cover composition's fullest frame", async () => {
  const ctx = sample();
  const drawn: Uint8Array[] = [];
  // each frame is a picture with more drawn on it than the one before, the last one empty
  ctx.renderer.stills = async (_target, frames, { outDir }) =>
    frames.map((frame, i) => {
      const png = new PNG({ width: 64, height: 36 });
      png.data.fill(255);
      const rows = i === frames.length - 1 ? 0 : 6 * (i + 1);
      for (let at = 0; at < rows * 64; at++) png.data.set([20, 40, 90, 255], (at + 64) * 4);
      const file = path.join(outDir, `${frame}.png`);
      fs.mkdirSync(outDir, { recursive: true });
      drawn.push(new Uint8Array(PNG.sync.write(png)));
      fs.writeFileSync(file, drawn.at(-1)!);
      return { frame, t: frame, file };
    });
  const r = await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'moga-sample', composition: 'promo' });
  assert.equal(r.warnings, undefined);
  const { previews } = readAny(fs.readFileSync(r.file));
  assert.deepEqual(Object.keys(previews), ['light.png']);
  assert.deepEqual(Buffer.from(previews['light.png']!), Buffer.from(drawn[2]!));
});

test('pack_project_package takes the compositions and what they need, and says what it leaves out', async () => {
  const ctx = sample();
  const r = await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'moga-sample', composition: 'promo', preview: false });
  assert.equal(r.kind, 'project');
  assert.equal(r.title, ctx.project.name);
  assert.equal(r.compositions[0], 'promo');
  assert.deepEqual([...r.compositions].sort(), tsxNames(ctx.project));
  for (const f of [
    'moga.json',
    'TASTE.md',
    'compositions/promo.tsx',
    'components/m3e-button/schema.json',
    'media/app.webm',
    'media/coffee.webp',
    'library/folders.json',
  ])
    assert.ok(r.files.includes(f), f);
  assert.ok(!r.files.some((f: string) => /^(\.branches|chats|out|history|golden)\//.test(f) || f === 'library/examples/e1.json' || f === 'media/unused.mp4'));
  const why = Object.fromEntries(r.skipped.map((s: { path: string; why: string }) => [s.path, s.why]));
  assert.equal(why['media/unused.mp4'], 'no composition uses it');
  assert.match(why['chats/'], /chats stay/);
  assert.match(why['history/'], /version history/);
  assert.match(why['library/examples/e1.json'], /judgements/);
  assert.match(why['notes.psd'], /not \.psd/);
  // the paths of this computer stay on it
  const { files } = readAny(new Uint8Array(fs.readFileSync(r.file)));
  assert.equal(JSON.parse(new TextDecoder().decode(files['moga.json'])).codebases, undefined);
  // the same project packs to the same hash
  assert.equal((await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'moga-sample', composition: 'promo', preview: false })).hash, r.hash);
  await assert.rejects(run(ctx, 'pack_project_package', { version: '1.0.0', composition: 'nope', preview: false }), /no composition "nope"/);
});

test('a project written in TSX packs every composition, its media and the compositions it imports, and counts them all', async () => {
  const ctx = createContext(tmpProject('sample'));
  const d = ctx.project.dir;
  for (const f of fs.readdirSync(path.join(d, 'compositions'))) fs.rmSync(path.join(d, 'compositions', f), { recursive: true });
  fs.writeFileSync(
    path.join(d, 'compositions/orbit.tsx'),
    `export default <Composition id="orbit" width={1920} height={1080} fps={24} duration="2s">\n  <Image id="cup" src="media/coffee.webp" />\n</Composition>\n`,
  );
  fs.writeFileSync(
    path.join(d, 'compositions/tracks.tsx'),
    `import Orbit from "./orbit.tsx";\n\nexport default <Composition id="tracks" width={1920} height={1080} fps={24} duration="2s">\n  <Orbit id="a" />\n</Composition>\n`,
  );
  fs.writeFileSync(path.join(d, 'compositions/linked.tsx'), `export default <Composition id="linked" width={1920} height={1080} fps={24} duration="2s" />\n`);
  const r = await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'tsx-orbit', composition: 'tracks', preview: false });
  // the card counts what opening it brings back: three compositions, the cover's first
  assert.deepEqual(r.compositions, ['tracks', 'linked', 'orbit']);
  for (const f of ['compositions/tracks.tsx', 'compositions/linked.tsx', 'compositions/orbit.tsx', 'media/coffee.webp']) assert.ok(r.files.includes(f), f);
  assert.equal(Object.fromEntries(r.skipped.map((s: { path: string; why: string }) => [s.path, s.why]))['media/app.webm'], 'no composition uses it');
  // opening it brings back the same three
  const opened = await run(createContext(tmpProject('sample')), 'open_pack', {
    data: Buffer.from(fs.readFileSync(r.file)).toString('base64'),
    name: 'TSX orbit',
  });
  assert.deepEqual(tsxNames(createContext(opened.dir).project), ['linked', 'orbit', 'tracks']);
});

test('a project package carries the picture an imported shader samples', async () => {
  const ctx = createContext(tmpProject('sample'));
  const d = ctx.project.dir;
  fs.mkdirSync(path.join(d, 'components'), { recursive: true });
  fs.copyFileSync(path.join(d, 'media/coffee.webp'), path.join(d, 'media/noise.webp'));
  fs.writeFileSync(
    path.join(d, 'components/grain.tsx'),
    'export default () => (<Shader id="s" uNoise="media/noise.webp" frag="uniform sampler2D uNoise; void main() { gl_FragColor = texture2D(uNoise, gl_FragCoord.xy / uRes); }" />);',
  );
  fs.writeFileSync(
    path.join(d, 'compositions/grain.tsx'),
    `import Grain from "../components/grain.tsx";
export default <Composition id="film" width={320} height={180} fps={30} duration={2}>
  <Layer id="l">
    <Rect id="r" w={50} h={50} fill="#ffffff" />
    <Draw id="draw" in={[ref("r")]} />
    <Grain id="g" in={ref("draw")} />
    <Output id="o" in={ref("g")} />
  </Layer>
</Composition>;`,
  );
  const r = await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'grain', composition: 'grain', preview: false });
  const opened = await run(createContext(tmpProject('sample')), 'open_pack', { data: Buffer.from(fs.readFileSync(r.file)).toString('base64'), name: 'Grain' });
  for (const f of ['components/grain.tsx', 'media/noise.webp']) assert.deepEqual(fs.readFileSync(path.join(opened.dir, f)), fs.readFileSync(path.join(d, f)));
});

test('a project package opens as a new project; it never goes into an open one', async () => {
  const ctx = sample();
  const r = await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'moga-sample', preview: false });
  const data = Buffer.from(fs.readFileSync(r.file)).toString('base64');
  const other = createContext(tmpProject('sample'));
  await assert.rejects(run(other, 'import_package', { data }), /whole project: open it as a new project/);
  assert.throws(() => readPackage(new Uint8Array(fs.readFileSync(r.file))), /whole project/);
  const opened = await run(other, 'open_pack', { data, name: 'From the market' });
  assert.notEqual(opened.dir, ctx.project.dir);
  assert.equal(path.basename(opened.dir), 'From the market');
  const there = createContext(opened.dir);
  assert.deepEqual(tsxNames(there.project), tsxNames(ctx.project));
  assert.ok(fs.readFileSync(path.join(opened.dir, 'media', 'app.webm')).equals(fs.readFileSync(path.join(ctx.project.dir, 'media', 'app.webm'))));
  const config = JSON.parse(fs.readFileSync(path.join(opened.dir, 'moga.json'), 'utf8'));
  assert.deepEqual(config.from, { package: 'moga-sample', version: '1.0.0', hash: r.hash, title: r.title, license: 'MIT' });
  assert.ok(!fs.existsSync(path.join(opened.dir, 'chats')));
  // its compositions still read where it opened
  assert.ok((await compileTsx(opened.dir, 'compositions/promo.tsx')).composition);
});

test('a project package is checked whole: a changed file or a path a project package never holds is refused', async () => {
  const ctx = sample();
  const bytes = new Uint8Array(fs.readFileSync((await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'moga-sample', preview: false })).file));
  const entries = unzipSync(bytes);
  entries['project/TASTE.md'] = new TextEncoder().encode('changed');
  assert.throws(() => readAny(zipSync(entries)), /TASTE.md is not the file the package was made with/);

  const files = { 'moga.json': new TextEncoder().encode('{"name":"x"}'), 'compositions/a.json': new TextEncoder().encode('{}') };
  const hashes = (f: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(f).map(([k, b]) => [k, sha(b)]));
  const manifest = (f: Record<string, Uint8Array>, compositions = ['a']): ProjectManifest => ({
    format: 1,
    kind: 'project',
    name: 'x',
    version: '1.0.0',
    title: 'x',
    description: '',
    license: 'MIT',
    compositions,
    files: hashes(f),
    hash: contentHash(hashes(f)),
  });
  assert.equal(readAny(zipPackage(manifest(files), files)).manifest.kind, 'project');
  const chats = { ...files, 'chats/c.json': new TextEncoder().encode('{}') };
  assert.throws(() => readAny(zipPackage(manifest(chats), chats)), /never holds chats\/c.json/);
  assert.throws(() => readAny(zipPackage(manifest(files, ['b']), files)), /lists composition b but has no compositions\/b.json or .tsx/);
  const { 'moga.json': _, ...bare } = files;
  assert.throws(() => readAny(zipPackage(manifest(bare), bare)), /no moga.json/);
});

test('a project goes to the Hub: listed under kind project only, its card counts what it holds, hub_import opens it new', async () => {
  const ctx = sample();
  const r = await run(ctx, 'hub_publish', { whole_project: true, version: '1.0.0', name: 'moga-sample', description: 'A launch film', preview: false });
  assert.equal(r.version, '1.0.0');
  // its video and sound went as pieces apart from the package; its pictures stayed in it
  const slim = readAny(new Uint8Array(await (await bucket.get(`blobs/${r.hash}.mogapkg`))!.arrayBuffer()));
  assert.deepEqual(Object.keys(slim.remote).sort(), ['media/app.webm', 'media/launch-sequence.mp3', 'media/music.mp3', 'media/studio-take.webm']);
  assert.ok(slim.files['media/coffee.webp']);

  const user = createContext(tmpProject('sample'));
  // a search with no kind lists what one imports into a project, so a MOGA from before never sees a project
  assert.deepEqual((await run(user, 'hub_search', { query: 'moga-sample' })).packages, []);
  const [card] = (await run(user, 'hub_search', { query: 'launch film', kind: 'project' })).packages;
  assert.equal(card.kind, 'project');
  assert.equal(card.compositions.length, tsxNames(ctx.project).length);
  assert.deepEqual(card.contents, { composition: tsxNames(ctx.project).length, component: 7, media: 8 });
  assert.equal((await fetch(`${base}/v1/packages?kind=nope`)).status, 400);
  // all lists it beside what one imports (the Marketplace's 全部), a page at a time
  const all = (await run(user, 'hub_search', { kind: 'all', limit: 100 })).packages as { name: string; kind: string }[];
  assert.ok(all.some((c) => c.name === 'moga-sample'));
  const paged = [
    ...(await run(user, 'hub_search', { kind: 'all', limit: 1 })).packages,
    ...(await run(user, 'hub_search', { kind: 'all', limit: 1, offset: 1 })).packages,
  ] as { name: string }[];
  assert.deepEqual(
    paged.map((c) => c.name),
    all.slice(0, 2).map((c) => c.name),
  );
  // a project is listed whole, never item by item
  assert.ok(!(await run(user, 'hub_items', { query: 'moga-sample' })).items.length);

  const before = fs.readdirSync(path.join(user.project.dir, 'compositions')).sort();
  const got = await run(user, 'hub_import', { name: 'moga-sample' });
  assert.equal(got.opened, true);
  assert.equal(got.from.package, 'moga-sample');
  assert.equal(got.later, undefined);
  assert.deepEqual(fs.readdirSync(path.join(user.project.dir, 'compositions')).sort(), before);
  assert.ok(fs.readFileSync(path.join(got.dir, 'media', 'music.mp3')).equals(fs.readFileSync(path.join(ctx.project.dir, 'media', 'music.mp3'))));
  // opened from the market's link, it opens with the slim package and its video and sound come after (fetch_media)
  const opened = await run(user, 'open_pack', { url: `${base}/v1/blobs/${r.hash}` });
  assert.equal(opened.later, 4);
  assert.ok(!fs.existsSync(path.join(opened.dir, 'media', 'music.mp3')));
  await run(createContext(opened.dir), 'fetch_media', {});
  assert.ok(fs.readFileSync(path.join(opened.dir, 'media', 'music.mp3')).equals(fs.readFileSync(path.join(ctx.project.dir, 'media', 'music.mp3'))));
  await assert.rejects(run(user, 'hub_import', { name: 'moga-sample', items: ['component:m3e-button'] }), /no item component:m3e-button/);
  // a name stays one kind
  await assert.rejects(run(ctx, 'hub_publish', { tag: 'm3e-button', version: '9.0.0', name: 'moga-sample', preview: false }), /is a project/);
});

test('hub_outdated lists the project package a project was opened from once the Hub has a newer one', async () => {
  const ctx = sample();
  await run(ctx, 'hub_publish', { whole_project: true, version: '1.0.0', name: 'outdated-sample', preview: false });
  const got = await run(createContext(tmpProject('sample')), 'hub_import', { name: 'outdated-sample' });
  const copy = createContext(got.dir);
  const projectRows = async () => ((await run(copy, 'hub_outdated')) as { project?: true }[]).filter((o) => o.project);
  assert.deepEqual(await projectRows(), [], 'the newest version is the one it came from');

  fs.writeFileSync(path.join(ctx.project.dir, 'README.md'), 'A newer cut.\n');
  await run(ctx, 'hub_publish', { whole_project: true, version: '1.0.1', name: 'outdated-sample', preview: false });
  assert.deepEqual(await projectRows(), [{ tag: '', name: 'outdated-sample', version: '1.0.0', latest: '1.0.1', project: true }]);
  // project: true asks about the project alone, as the Studio does when it opens one
  assert.deepEqual(await run(copy, 'hub_outdated', { project: true }), await projectRows());
  assert.deepEqual(await run(ctx, 'hub_outdated', { project: true }), [], 'a project from no package asks nothing');
  // the copy is never touched: the newer one opens beside it
  const next = await run(copy, 'hub_import', { name: 'outdated-sample' });
  assert.notEqual(next.dir, got.dir);
  assert.equal(JSON.parse(fs.readFileSync(path.join(got.dir, 'moga.json'), 'utf8')).from.version, '1.0.0');
});

test('a file of a project opened from the Hub, lost from where it was, is downloaded again (refetch_media)', async () => {
  const ctx = createContext(tmpProject('sample'));
  const r = await run(ctx, 'hub_publish', { whole_project: true, version: '1.0.0', name: 'refetch-sample', preview: false });
  const opened = await run(createContext(tmpProject('sample')), 'open_pack', { url: `${base}/v1/blobs/${r.hash}` });
  const copy = createContext(opened.dir);
  await run(copy, 'fetch_media', {});
  // lost from the browser's storage: a video kept as pieces on the Hub, and a picture kept in the package
  for (const f of ['studio-take.webm', 'coffee.webp']) fs.rmSync(path.join(opened.dir, 'media', f));
  const gone = (await run(copy, 'missing_media')) as { name: string; src: string; from?: { package: string } }[];
  assert.deepEqual(gone.map((m) => m.name).sort(), ['coffee.webp', 'studio-take.webm']);
  assert.ok(gone.every((m) => m.from?.package === 'refetch-sample'));
  for (const m of gone) await run(copy, 'refetch_media', { media: m.src });
  for (const f of ['studio-take.webm', 'coffee.webp'])
    assert.ok(fs.readFileSync(path.join(opened.dir, 'media', f)).equals(fs.readFileSync(path.join(ctx.project.dir, 'media', f))), f);
  assert.deepEqual(await run(copy, 'missing_media'), []);
});

test('a project package reopens a shader imported by package name without unused pictures', async (t) => {
  const ctx = createContext(tmpProject('sample'));
  const bytes = grainPng(32);
  for (const [rel, data] of Object.entries({ ...shaderFiles, [picture]: bytes, 'media/unused.png': bytes })) {
    fs.mkdirSync(path.dirname(path.join(ctx.project.dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(ctx.project.dir, rel), data);
  }
  const pack = await run(ctx, 'pack_project_package', { version: '1.0.0', name: 'texture', composition: 'plate', preview: false });
  const copy = await run(createContext(tmpProject('sample')), 'open_pack', { data: fs.readFileSync(pack.file).toString('base64'), name: 'Texture' });
  fs.writeFileSync(path.join(ctx.project.dir, picture), grainPng(200));
  await checkGrain(copy.dir, bytes);
  const preview = await grainPreview(t, copy.dir);
  await preview(bytes);
  assert.ok(!fs.existsSync(path.join(copy.dir, 'media/unused.png')));
});
