// import_item, export_item and update_original of a TSX composition (ops/tsx-exchange.ts).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';
import { checkGrain, grain, picture, shaderFiles } from './shader-files.ts';
import { grainPreview, grainPng } from './shader-preview.ts';
import { tsxMediaNamed } from '../ops/media-used.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { tsxExportBundle, tsxPushBack } from '../ops/tsx-exchange.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const opened: { renderer: { close(): Promise<void> | void } }[] = [];
after(() => Promise.all(opened.map((c) => c.renderer.close())));

const card = `export default (
  <Composition id="end-card" width={1280} height={720} fps={30} duration={2}>
    <Rect id="plate" w={400} h={200} x={640} y={360} fill="#6b4f8a" />
  </Composition>
);
`;
const film = `import EndCard from "./end-card.tsx";

export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Image id="photo" src="media/photo.png" x={640} y={360} w={1280} h={720} />
    <EndCard id="end" start={2} duration={2} />
  </Composition>
);
`;

function project(files: Record<string, string>) {
  const dir = filmProject();
  const ctx = createContext(dir);
  opened.push(ctx);
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return ctx;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('a TSX composition copied from another project brings what it imports and names, and says where it came from', async () => {
  const a = project({
    'compositions/film.tsx': film,
    'compositions/end-card.tsx': card,
  });
  fs.mkdirSync(path.join(a.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(a.project.dir, 'media', 'photo.png'), PNG);
  const opened_ = (await registry.run('open_project', { dir: a.project.dir }, a)) as { id: string };
  // an end card of the same name here that differs: the copy imports its own
  const b = project({
    'compositions/end-card.tsx': card.replace('#6b4f8a', '#000000'),
  });
  const r = (await registry.run('import_item', { project: opened_.id, kind: 'composition', name: 'film' }, b)) as any;
  assert.equal(r.name, 'film');
  assert.equal(r.from.project, opened_.id);
  assert.deepEqual(r.media, ['media/photo.png']);
  assert.ok(fs.existsSync(path.join(b.project.dir, 'media', 'photo.png')));
  const copy = fs.readFileSync(path.join(b.project.dir, 'compositions', 'film.tsx'), 'utf8');
  assert.match(copy, /^import EndCard from "\.\/end-card-2\.tsx";/);
  assert.match(copy, new RegExp(`export const meta = \\{"from":\\{"project":"${opened_.id}"`));
  assert.match(fs.readFileSync(path.join(b.project.dir, 'compositions', 'end-card-2.tsx'), 'utf8'), /id="end-card-2"/);
  assert.match(fs.readFileSync(path.join(b.project.dir, 'compositions', 'end-card.tsx'), 'utf8'), /#000000/, 'the one here stays');
  const lint = (await registry.run('lint', { composition: 'film' }, b)) as {
    issues: { severity: string }[];
  };
  assert.deepEqual(
    lint.issues.filter((x) => x.severity === 'error'),
    [],
  );
  // again: a second copy, never over the first
  assert.equal(((await registry.run('import_item', { project: opened_.id, kind: 'composition', name: 'film' }, b)) as any).name, 'film-2');

  // the copy changed and written back over its original, which has no origin of its own and imports its own end card
  const f = path.join(b.project.dir, 'compositions', 'film.tsx');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('duration={4}', 'duration={6}'));
  const back = (await registry.run('update_original', { kind: 'composition', name: 'film' }, b)) as any;
  assert.equal(back.project, opened_.id);
  const orig = fs.readFileSync(path.join(a.project.dir, 'compositions', 'film.tsx'), 'utf8');
  assert.match(orig, /duration=\{6\}/);
  assert.match(orig, /id="film"/);
  assert.doesNotMatch(orig, /export const meta/);
  assert.match(fs.readFileSync(f, 'utf8'), new RegExp(`"version":"${back.version}"`));
});

test('a TSX composition exported as a bundle and imported from it', async () => {
  const a = project({
    'compositions/film.tsx': film,
    'compositions/end-card.tsx': card,
  });
  fs.mkdirSync(path.join(a.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(a.project.dir, 'media', 'photo.png'), PNG);
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  const out = (await registry.run('export_item', { kind: 'composition', name: 'film', to }, a)) as any;
  assert.equal(out.bundle, path.join(to, 'film.moga'));
  for (const f of ['compositions/film.tsx', 'compositions/end-card.tsx', 'media/photo.png', 'moga-bundle.json'])
    assert.ok(fs.existsSync(path.join(out.bundle, f)), f);
  const b = project({});
  const r = (await registry.run('import_item', { bundle: out.bundle, as: 'opening' }, b)) as any;
  assert.equal(r.name, 'opening');
  const copy = fs.readFileSync(path.join(b.project.dir, 'compositions', 'opening.tsx'), 'utf8');
  assert.match(copy, /id="opening"/);
  assert.match(copy, /^import EndCard from "\.\/end-card\.tsx";/);
  assert.ok(fs.existsSync(path.join(b.project.dir, 'compositions', 'end-card.tsx')));
  // the zipped bundle reads the same
  const z = (await registry.run('export_item', { kind: 'composition', name: 'film', to, zip: true }, a)) as any;
  const c = project({});
  assert.equal(((await registry.run('import_item', { bundle: z.bundle }, c)) as any).name, 'film');
});

test('a composition copied from a project of an earlier format comes in with the files its groups went into', async () => {
  const placed = '<Group id="stage" x={5}><Rect id="late" start={1} w={9} h={9} fill="#fff" /><Rect id="soon" w={9} h={9} fill="#fff" /></Group>';
  const a = project({
    'moga.json': JSON.stringify({ name: 'old', format: '2.0' }),
    'compositions/film.tsx': `import Dot from "../components/dot.tsx";
export default (<Composition id="film" width={320} height={180} fps={30} duration={4}>${placed}<Dot id="dot" /></Composition>);
`,
    'components/dot.tsx': `export default () => (<Group id="root">${placed}</Group>);\n`,
  });
  const b = project({});
  const { id } = (await registry.run('open_project', { dir: a.project.dir }, a)) as { id: string };
  fs.writeFileSync(path.join(a.project.dir, 'moga.json'), JSON.stringify({ name: 'old', format: '2.0' }));
  await registry.run('import_item', { project: id, kind: 'composition', name: 'film', as: 'copy' }, b);
  const has = (dir: string) =>
    (fs.readdirSync(path.join(b.project.dir, dir), { recursive: true }) as string[])
      .map((f) => f.split(path.sep).join('/'))
      .filter((f) => f.endsWith('.tsx'))
      .sort();
  assert.deepEqual(has('compositions'), ['copy.tsx', 'copy/stage.tsx', 'teaser.tsx']);
  assert.deepEqual(has('components'), ['dot.tsx', 'dot/stage.tsx']);
  const { diagnostics } = await compileTsx(b.project.dir, 'compositions/copy.tsx');
  assert.deepEqual(
    diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
});

test('a composition is copied with its parts, beside one of the same name, and back', async () => {
  const parted = `import Intro from "./film/intro.tsx";

export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Intro id="intro" duration={4} />
  </Composition>
);
`;
  const intro = (fill: string) => `import EndCard from "../end-card.tsx";

export default () => (
  <Group id="root">
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="${fill}" />
    <EndCard id="end" start={2} duration={2} />
  </Group>
);
`;
  const files = (fill: string) => ({ 'compositions/film.tsx': parted, 'compositions/film/intro.tsx': intro(fill), 'compositions/end-card.tsx': card });
  const a = project(files('#ff0000'));
  const b = project({ ...files('#0000ff'), 'compositions/end-card.tsx': card.replace('#6b4f8a', '#000000') });
  const text = (c: typeof a, f: string) => fs.readFileSync(path.join(c.project.dir, 'compositions', f), 'utf8');
  const { id } = (await registry.run('open_project', { dir: a.project.dir }, a)) as { id: string };
  const r = (await registry.run('import_item', { project: id, kind: 'composition', name: 'film' }, b)) as any;
  assert.equal(r.name, 'film-2');
  assert.match(text(b, 'film-2.tsx'), /"\.\/film-2\/intro\.tsx"/);
  assert.match(text(b, 'film-2/intro.tsx'), /#ff0000/);
  assert.match(text(b, 'film-2/intro.tsx'), /"\.\.\/end-card-2\.tsx"/);
  assert.match(text(b, 'film/intro.tsx'), /#0000ff/, 'the one here keeps its own part');
  assert.ok((await compileTsx(b.project.dir, 'compositions/film-2.tsx')).composition);

  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-parts-'));
  tsxExportBundle(b.project, 'film-2', out, false);
  assert.ok(fs.existsSync(path.join(out, 'compositions/film-2/intro.tsx')));

  fs.writeFileSync(path.join(b.project.dir, 'compositions/film-2/intro.tsx'), text(b, 'film-2/intro.tsx').replace('#ff0000', '#00ff00'));
  tsxPushBack(b.project, a.project, 'film-2');
  assert.match(text(a, 'film/intro.tsx'), /#00ff00/);
  assert.match(text(a, 'film/intro.tsx'), /"\.\.\/end-card\.tsx"/);
});

test('preview loses the sampler when its package is missing and reads a replacement at the same URL', async (t) => {
  const { dir } = project(shaderFiles).project;
  const file = path.join(dir, picture);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, grainPng(21));
  const preview = await grainPreview(t, dir);
  await preview(grainPng(21));
  fs.unlinkSync(path.join(dir, grain));
  await assert.rejects(preview(grainPng(21)), /missing package shader/);
  fs.writeFileSync(path.join(dir, grain), shaderFiles[grain]);
  fs.unlinkSync(file);
  await preview(null);
  fs.writeFileSync(file, grainPng(98));
  await preview(grainPng(98));
});

test('a copy and an exported bundle bring the pages the film shows, the whole package it draws with and the translations of its words', async () => {
  const a = project({
    'compositions/film.tsx': `import Note from "@film/notes/note.tsx";

export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Html id="card" src="pages/card" x={640} y={360} w={400} h={200} />
    <Note id="note" />
  </Composition>
);
`,
    'pages/card/index.html': '<!doctype html><img src="/media/in-page.png"><script src="card.js"></script>',
    'pages/card/card.js': 'moga.onFrame(() => {});',
    'media/in-page.png': 'picture',
    'locales/ja.json': JSON.stringify({ hi: 'やあ', 'not in the film': '…' }),
    'packages/@film/notes/note.tsx': 'export default () => <Text id="t" text="hi" x={640} y={600} />;\n',
    'packages/@film/notes/fonts.css': '/* fonts */',
  });
  const config = path.join(a.project.dir, 'moga.json');
  const record = { name: '@film/notes', version: '1.2.0', hash: 'sha256-0' };
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), packages: { '@film/notes': record } }));
  const { id } = (await registry.run('open_project', { dir: a.project.dir }, a)) as { id: string };
  const copied = project({});
  await registry.run('import_item', { project: id, kind: 'composition', name: 'film', as: 'copy' }, copied);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-out-'));
  const { bundle } = (await registry.run('export_item', { kind: 'composition', name: 'film', to: out }, a)) as { bundle: string };
  for (const dir of [copied.project.dir, bundle]) {
    for (const f of ['pages/card/index.html', 'pages/card/card.js', 'media/in-page.png', 'packages/@film/notes/fonts.css'])
      assert.ok(fs.existsSync(path.join(dir, f)), `${f} in ${dir}`);
    const json = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.deepEqual(json('moga.json').packages['@film/notes'], record);
    assert.deepEqual(json('locales/ja.json'), { hi: 'やあ' }, 'the translations of its words');
  }
});

test('a renamed nested composition keeps its package shader and only its own picture', async (t) => {
  const a = project({
    ...shaderFiles,
    'compositions/film.tsx': film
      .replace('./end-card.tsx', './plate.tsx')
      .replace(/<Image .*\/>/, '')
      .replace('import EndCard', 'import /* child */ EndCard'),
    'components/unused.tsx': shaderFiles[grain].replace(picture, 'media/unused.png'),
    'media/unused.png': 'unused',
  });
  const dir = a.project.dir;
  const out = filmProject();
  assert.deepEqual(tsxExportBundle(a.project, 'film', out, true).missing, [picture]);
  const bytes = grainPng(74);
  fs.writeFileSync(path.join(dir, picture), bytes);
  const b = project({ 'compositions/plate.tsx': card });
  const { id } = (await registry.run('open_project', { dir }, a)) as { id: string };
  await registry.run('import_item', { project: id, kind: 'composition', name: 'film', as: 'copy' }, b);
  fs.writeFileSync(path.join(dir, picture), grainPng(200));
  await checkGrain(b.project.dir, bytes, 'copy');
  const preview = await grainPreview(t, b.project.dir, true);
  await preview(bytes);
  assert.ok(fs.existsSync(path.join(b.project.dir, 'compositions/plate-2.tsx')));
  assert.ok(!fs.existsSync(path.join(b.project.dir, 'media/unused.png')));
  const dependency = 'packages/@film/noise/second.tsx';
  fs.writeFileSync(path.join(dir, dependency), shaderFiles[grain].replace(picture, 'media/second.png'));
  fs.writeFileSync(path.join(dir, grain), 'import Second from "./second.tsx";\n' + shaderFiles[grain]);
  assert.deepEqual(tsxMediaNamed(dir, 'film'), [picture, 'media/second.png']);
  assert.deepEqual(tsxExportBundle(a.project, 'film', out, true).missing, ['media/second.png']);
  assert.ok(fs.existsSync(path.join(out, dependency)));
  fs.writeFileSync(path.join(dir, grain), 'import Again from "./grain.tsx";\n' + shaderFiles[grain]);
  assert.deepEqual(tsxMediaNamed(dir, 'film'), [picture]);
  assert.throws(() => tsxExportBundle(a.project, 'film', out, true), /imports itself/);
  fs.unlinkSync(path.join(dir, grain));
  assert.deepEqual(tsxMediaNamed(dir, 'film'), []);
});

test("a film's own tokens go with it into a bundle and another project, where one already here keeps its value", async () => {
  const film = `export default (
  <Composition id="film" width={400} height={400} fps={30} duration={2}>
    <Rect id="r" x={0} y={0} w={token("size.box")} h={90} fill="linear-gradient(90deg, {brand.ink}, {md.sys.color.surface})" />
  </Composition>
);
`;
  const a = project({ 'compositions/film.tsx': film });
  const run = (ctx: typeof a, op: string, input: Record<string, unknown>) => registry.run(op, input, ctx) as Promise<any>;
  await run(a, 'put_token', { ref: '{brand.red}', type: 'color', value: '#d93025', dark: '#f28b82' });
  // an alias brings what it stands for, and a token nothing here names stays
  await run(a, 'put_token', { ref: '{brand.ink}', type: 'color', value: '{brand.red}' });
  await run(a, 'put_token', { ref: '{brand.unused}', type: 'color', value: '#000000' });
  await run(a, 'put_token', { ref: '{size.box}', type: 'dimension', value: 96 });
  assert.deepEqual((await compileTsx(a.project.dir, 'compositions/film.tsx')).diagnostics, []);

  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tokens-')), 'film.moga');
  const bundle = tsxExportBundle(a.project, 'film', out, true);
  assert.deepEqual([...bundle.tokens].sort(), ['brand.ink', 'brand.red', 'size.box']);
  assert.deepEqual((await compileTsx(out, 'compositions/film.tsx')).diagnostics, []);

  const b = project({});
  await run(b, 'put_token', { ref: '{size.box}', type: 'dimension', value: 12 });
  const { id } = (await run(b, 'open_project', { dir: a.project.dir })) as { id: string };
  const r = await run(b, 'import_item', { project: id, kind: 'composition', name: 'film' });
  assert.deepEqual([...r.tokens].sort(), ['brand.ink', 'brand.red']);
  assert.ok(r.warnings.some((w: string) => w.includes('{size.box}')));
  assert.deepEqual((await compileTsx(b.project.dir, 'compositions/film.tsx')).diagnostics, []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(b.project.dir, 'tokens.json'), 'utf8')).size.box.$value, 12);
});
