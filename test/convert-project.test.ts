// convert_project (ops/registry/convert-project.ts, issue #1327): a JSON project written as TSX once, the library's
// components as packages, the JSON kept aside, undone as one change; one that would not compile changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { seedComponent, legacyComponent, jsonProject, REPO } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';
import { MG } from '../ops/project.ts';
import { folderFiles } from '../ops/packages.ts';
import { exampleHash, exampleHashes, nodeHost } from '../engine/convert-host.ts';
import { convertComposition } from '../engine/convert-core.ts';
import { compileTsx, compileTsxSources } from '../ops/tsx-compile.ts';
import { versionSource } from '../ops/engine-history.ts';
import { projectNow } from '../agent/project-now.ts';
import { compositionNow } from '../agent/composition-index.ts';
import { overview } from '../mcp/server.ts';
import type { Converted } from '../ops/registry/convert-project.ts';

/** A conversion is gone back over from history, to just before it (restore); undo stops at it (ops/history.ts
 * MIGRATIONS). */
async function revertConversion(ctx: Context) {
  await assert.rejects(registry.run('undo', {}, ctx), /nothing to undo/);
  const h = (await registry.run('history', {}, ctx)) as {
    id: string;
    op: string;
  }[];
  await registry.run('restore', { commit: h.find((c) => c.op === 'convert_project')!.id, before: true }, ctx);
}
import { parseTsx } from '../ops/tsx-parse.ts';
import { FORMAT } from '../core/format-version.ts';
import { sourceFiles } from '../ops/engine-preview.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { tsxFiles } from '../ops/tsx-files.ts';
import { copyInto } from '../ops/exchange.ts';
import { runOn } from '../hub/engine/run.ts';
import { applyAll, formatFile, parseFile, type Files } from '../core/sync-patch.ts';

/** The files in a folder (a folder left empty is nothing to the history). */
const ls = (dir: string, sub: string) => {
  const at = path.join(dir, sub);
  return fs.existsSync(at)
    ? fs
        .readdirSync(at)
        .filter((f) => fs.statSync(path.join(at, f)).isFile())
        .sort()
    : [];
};

test('conversion reuses one native definition and isolates a project DOM component in an Html layer', async () => {
  const dir = jsonProject('components');
  const ctx = createContext(dir);
  seedComponent(dir, { ...legacyComponent, tag: 'local-caption' });
  const file = path.join(dir, 'compositions/reuse.json');
  const source = JSON.stringify({
    version: 2,
    meta: { width: 1280, height: 720, fps: 30, duration: 2 },
    elements: [
      { id: 'first', type: 'component', props: { tag: 'stat-tile', attrs: { target: 125 }, x: 320, y: 360 } },
      { id: 'second', type: 'component', props: { tag: 'stat-tile', attrs: { target: 725 }, x: 960, y: 360 } },
      { id: 'caption', type: 'component', props: { tag: 'local-caption', attrs: { label: 'Example' } } },
    ],
  });
  fs.writeFileSync(file, source);
  await registry.run('convert_project', {}, ctx);
  const text = fs.readFileSync(path.join(dir, 'compositions/reuse.tsx'), 'utf8');
  assert.match(text, /import StatTile from "@moga\/components\/stat-tile\.tsx"/);
  assert.match(text, /<StatTile\b[^>]*id="first"[^>]*target=\{125\}/);
  assert.match(text, /<StatTile\b[^>]*id="second"[^>]*target=\{725\}/);
  assert.match(text, /<Html\b[^>]*pages\/local-caption\/index\.html/);
  // the project says nothing of where the MOGA that converted it is
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'pages/local-caption/index.html'), 'utf8'), /(\.\.\/){3}/);
  assert.ok((await compileTsx(dir, 'compositions/reuse.tsx')).composition);
  assert.equal(fs.readFileSync(path.join(dir, 'archive/json/compositions/reuse.json'), 'utf8'), source);
  await revertConversion(ctx);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
  assert.ok(!fs.existsSync(path.join(dir, 'compositions/reuse.tsx')));
});

for (const kind of ['bundle', 'package']) {
  test('conversion keeps edited source and schema from a ' + kind, async () => {
    const original = createContext(jsonProject('components'));
    const tag = 'stat-tile';
    const pack = { name: '@moga/components', version: '1.0.0', preview: false };
    const { file } = (
      kind === 'bundle'
        ? await registry.run('pack_folder', { ...pack, items: [{ kind: 'component', name: tag }], title: 'Components' }, original)
        : await registry.run('pack_component', { ...pack, tag }, original)
    ) as { file: string };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-import-'));
    fs.writeFileSync(path.join(dir, 'moga.json'), '{}');
    const ctx = createContext(dir);
    await registry.run('import_package', { path: file }, ctx);
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    const json = JSON.stringify({
      version: 2,
      meta: { width: 640, height: 360, fps: 10, duration: 1 },
      elements: [
        { id: 'tile', type: 'component', props: { tag, w: 300, h: 300, x: 100 }, anim: [{ prop: 'x', at: 0, from: 100, to: 200, dur: 0.8, ease: 'linear' }] },
        { id: 'copy', type: 'component', props: { tag, w: 300, h: 300, x: 480, attrs: { target: 123 } } },
      ],
    });
    const composition = path.join(dir, 'compositions/tile.json');
    fs.writeFileSync(composition, json);
    const folder = path.join(dir, 'components', tag);
    const code = path.join(folder, 'component.tsx');
    const schema = path.join(folder, 'schema.json');
    const source = fs.readFileSync(code, 'utf8');
    const defaults = JSON.parse(fs.readFileSync(schema, 'utf8'));
    for (const edit of ['stock', 'source', 'schema', 'repacked']) {
      fs.writeFileSync(code, edit === 'source' ? source.replace('label.textContent = p.label;', 'label.textContent = "LOCAL EDIT " + p.label;') : source);
      if (edit === 'schema' || edit === 'repacked') {
        defaults.properties.target.default = 555;
        fs.writeFileSync(schema, JSON.stringify(defaults));
      }
      // A republished copy has a valid package hash of its own, even if the schema was edited before packing.
      if (edit === 'repacked') {
        const next = { ...pack, version: '1.1.0' };
        const updated = (
          kind === 'bundle'
            ? await registry.run('pack_folder', { ...next, items: [{ kind: 'component', name: tag }], title: 'Components' }, ctx)
            : await registry.run('pack_component', { ...next, tag }, ctx)
        ) as { file: string };
        await registry.run('import_package', { path: path.resolve(dir, updated.file), replace: true }, ctx);
      }
      // Web builds carry the library without the example folders.
      const host = nodeHost(dir, REPO, { 'components/stat-tile': exampleHash(folderFiles(path.join(REPO, 'examples/components/components/stat-tile'))) });
      const repo = REPO.replaceAll('\\', '/');
      const web = await convertComposition({
        compiled: ctx.project.compiled({ composition: 'tile' }),
        composition: 'tile',
        dir: dir.replaceAll('\\', '/'),
        out: dir.replaceAll('\\', '/'),
        repo,
        from: 'tile',
        host: { ...host, list: (folder) => (folder.startsWith(repo + '/examples/') ? null : host.list(folder)) },
      });
      assert.equal(
        [...web.files.values()].some((v) => typeof v === 'string' && v.includes('<StatTile ')),
        edit === 'stock',
      );
      const result = (await registry.run('convert_project', {}, ctx)) as Converted;
      const text = fs.readFileSync(path.join(dir, 'compositions/tile.tsx'), 'utf8');
      assert.deepEqual(result.converted[0]!.missing, []);
      if (edit === 'stock') {
        assert.match(text, /<StatTile /);
      } else {
        assert.doesNotMatch(text, /<StatTile /);
        assert.match(text, /<Html id="tile"[^>]*x=\{\[\{ at: 0, value: 100 \}, \{ at: 0.8, value: 200 \}/);
        assert.match(text, /<Html id="copy"[^>]*param:target=\{123\}/);
        if (edit === 'source') assert.match(fs.readFileSync(path.join(dir, 'pages/stat-tile/component.js'), 'utf8'), /LOCAL EDIT/);
        else {
          const page = fs.readFileSync(path.join(dir, 'pages/stat-tile/index.html'), 'utf8');
          const params = JSON.parse(/<script type="application\/moga\+json">(.+?)<\/script>/.exec(page)![1]!).params;
          assert.equal(params.target.default, 555);
        }
      }
      await revertConversion(ctx);
      assert.equal(fs.readFileSync(composition, 'utf8'), json);
      assert.equal(fs.readFileSync(code, 'utf8').includes('LOCAL EDIT'), edit === 'source');
    }
    fs.writeFileSync(code, 'export default class { renderAt( {');
    await assert.rejects(registry.run('convert_project', {}, ctx), /tile\/tile: cannot preserve component <stat-tile>/);
    assert.equal(fs.readFileSync(composition, 'utf8'), json);
    assert.ok(!fs.existsSync(path.join(dir, 'compositions/tile.tsx')));
  });
}

test('a directly translated tag also uses the edited project definition', async () => {
  const dir = jsonProject('tobs');
  const ctx = createContext(dir);
  const tag = 'm3e-button';
  seedComponent(dir, { tag, ...legacyComponent, file: 'component.ts' });
  const { pages } = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.ok(pages.includes('pages/m3e-button/'));
  assert.match(fs.readFileSync(path.join(dir, 'pages/m3e-button/component.js'), 'utf8'), /this\.textContent = props.label/);
});

test("in the tab, where only the hashes of MOGA's example components come with the build, the sample's m3e-shape is drawn natively, as it is here", async () => {
  const dir = jsonProject('sample');
  const ctx = createContext(dir);
  fs.writeFileSync(
    path.join(dir, 'compositions/shape.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 640, height: 360, fps: 30, duration: 1 },
      elements: [
        {
          id: 'blob',
          type: 'component',
          props: { tag: 'm3e-shape', x: 320, y: 180, w: 120, h: 120, attrs: { from: 'cookie-6', to: 'flower', width: 120, height: 120, color: '#e04040' } },
        },
      ],
    }),
  );
  // the tab's MOGA: all of it but examples/, whose components it knows by their hashes (web/vite.config.ts)
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tab-repo-'));
  for (const name of fs.readdirSync(REPO))
    if (name !== 'examples' && !name.startsWith('.')) fs.symlinkSync(path.join(REPO, name), path.join(repo, name), 'junction');
  const host = nodeHost(dir, repo, exampleHashes(REPO));
  const converted = await convertComposition({
    compiled: ctx.project.compiled({ composition: 'shape' }),
    composition: 'shape',
    dir: dir.replaceAll('\\', '/'),
    out: dir.replaceAll('\\', '/'),
    repo: repo.replaceAll('\\', '/'),
    from: 'shape',
    host,
  });
  const text = [...converted.files.values()].filter((v) => typeof v === 'string').join('\n');
  assert.match(text, /<Morph /);
  assert.doesNotMatch(text, /<Html /);
  fs.rmSync(repo, { recursive: true, force: true });
});

test('a JSON project becomes TSX: the library as packages, the JSON kept aside, and going back to before it stays in that format', async () => {
  const dir = jsonProject('launch');
  const ctx = createContext(dir);
  const json = ls(dir, 'compositions');
  // a note on an element, said while the composition is in JSON
  await registry.run('add_note', { composition: 'showcase', element: 'logo-el', t: 6, text: 'the logo draws too fast' }, ctx);
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(
    r.converted.map((c) => c.composition),
    json.map((f) => f.replace(/\.json$/, '')),
  );
  assert.deepEqual(r.packages, ['@moga/launch']);
  assert.deepEqual(
    ls(dir, 'compositions'),
    json.map((f) => f.replace(/\.json$/, '.tsx')),
  );
  // the files its groups went into
  const parts = r.converted.flatMap((c) => c.files.filter((f) => f.split('/').length > 2));
  assert.ok(parts.length && parts.every((f) => fs.existsSync(path.join(dir, f))));
  assert.deepEqual(ls(dir, 'archive/json/compositions'), json);
  const text = fs.readFileSync(path.join(dir, 'compositions/showcase.tsx'), 'utf8');
  assert.match(text, /from "@moga\/launch\/[\w-]+\.tsx"/);
  assert.doesNotMatch(text, /Do not edit/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).packages['@moga/launch']);
  const s = await compileTsx(dir, 'compositions/showcase.tsx');
  assert.deepEqual(
    s.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  assert.ok(s.composition);
  // listed where compositions are, with the title it had
  const listed = (await registry.run('list_compositions', {}, ctx)) as {
    name: string;
    title: string;
    format?: string;
    fps: number;
  }[];
  assert.deepEqual(
    listed.find((c) => c.name === 'showcase'),
    { ...listed.find((c) => c.name === 'showcase'), title: 'Launch', format: 'tsx', fps: 30 },
  );
  const found = (await registry.run('search', { q: 'logo-el', kind: 'composition' }, ctx)) as { id: string }[];
  assert.deepEqual(
    found.map((h) => h.id),
    ['showcase'],
  );
  // what an agent is told of the project names it, and its index is its source
  assert.match(projectNow(ctx.project), /\n- showcase "Launch" [\d.]+s \d+x\d+ \(compositions\/showcase\.tsx\)\n/);
  const now = compositionNow(ctx.project, 'showcase');
  assert.match(now, /^<composition-now name="showcase" format="tsx" file="compositions\/showcase\.tsx" size="\d+x\d+" fps="30"/);
  assert.ok(now.includes(fs.readFileSync(path.join(dir, 'compositions', 'showcase.tsx'), 'utf8').trimEnd()));
  assert.ok(overview(ctx).includes(now));
  // the note names the element by its path in the TSX, and is still on it, at the same time
  const [note] = (await registry.run('list_notes', { composition: 'showcase' }, ctx)) as {
    targets: { element?: string }[];
    t: number;
    placed: { lapsed?: boolean; targets: { gone?: boolean }[] };
  }[];
  assert.equal(note!.targets[0]!.element, 'showcase/logo/logo-look/logo-frame/logo-world/logo-el@time/logo-el');
  assert.equal(note!.t, 6);
  assert.equal(note!.placed.targets[0]!.gone, undefined);
  assert.equal(note!.placed.lapsed, false);
  // once: nothing is left in JSON
  assert.deepEqual(((await registry.run('convert_project', {}, ctx)) as Converted).converted, []);
  await revertConversion(ctx);
  assert.deepEqual(ls(dir, 'compositions'), json);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).packages?.['@moga/launch'], undefined);
  // the package's copy is outside the history: converting again finds it the same and records it
  assert.deepEqual(((await registry.run('convert_project', {}, ctx)) as Converted).packages, ['@moga/launch']);
});

test("a project's own colours, sizes and eases keep their names, the ones in TASTE.md now in its tokens file, and going back to before it puts both back", async () => {
  const dir = jsonProject();
  fs.rmSync(path.join(dir, 'compositions'), { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'compositions'));
  const put = (rel: string, v: unknown) => fs.writeFileSync(path.join(dir, rel), typeof v === 'string' ? v : JSON.stringify(v));
  const read = (rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');
  const taste = `---\nextends: moga\nmaxHold: 4\ntokens:\n  brand:\n    ink: { $type: color, $value: "#101010", $extensions: { dark: "#f0f0f0" } }\n    red: { $type: color, $value: "#c00000" }\n---\n\nInk on paper.\n`;
  put('TASTE.md', taste);
  put('moga.json', { name: 'brand', tokens: 'design/tokens.json' });
  fs.mkdirSync(path.join(dir, 'design'));
  const tokens = {
    brand: { red: { $type: 'color', $value: '#ff0000' }, blue: { $type: 'color', $value: '#0000ff' } },
    size: { title: { $type: 'dimension', $value: 96 }, card: { $type: 'dimension', $value: 24 } },
    move: { in: { $type: 'spring', $value: { stiffness: 300, dampingRatio: 0.9 } } },
    md: { sys: { color: { primary: { $type: 'color', $value: '#123456' } } } },
  };
  put('design/tokens.json', tokens);
  put('compositions/film.json', {
    version: 2,
    meta: { width: 640, height: 360, fps: 30, duration: 2, background: '{brand.ink}' },
    elements: [
      { id: 'title', type: 'text', props: { text: 'Hi', x: 320, y: 100, fontSize: '{size.title}', color: '{brand.red}' } },
      { id: 'note', type: 'text', props: { text: 'Small', x: 320, y: 180, fontSize: '{video.type.body}', color: '{md.sys.color.on-surface}' } },
      {
        id: 'card',
        type: 'shape',
        props: { kind: 'rect', x: 100, y: 260, w: 120, h: 80, radius: '{size.card}', fill: '{md.sys.color.primary}' },
        anim: [{ prop: 'x', at: 0, from: 100, to: 400, ease: '{move.in}' }],
      },
      {
        id: 'turns',
        type: 'shape',
        props: { kind: 'rect', x: 500, y: 260, w: 80, h: 80, fill: '{brand.red}' },
        anim: [{ prop: 'fill', at: 0.5, to: '{brand.blue}', dur: 0.5 }],
      },
    ],
  });
  const was = read('compositions/film.json');
  const ctx = createContext(dir);
  await registry.run('convert_project', {}, ctx);
  const text = read('compositions/film.tsx');
  assert.match(text, /<Composition[^>]* background="\{brand\.ink\}"/);
  assert.match(text, /<Text id="title"[^>]* size=\{token\("size\.title"\)\}[^>]* color="\{brand\.red\}"/);
  assert.match(text, /<Text id="note"[^>]* size=\{token\("video\.type\.body"\)\}[^>]* color="\{md\.sys\.color\.on-surface\}"/);
  assert.match(text, /<Rect id="card"[^>]* radius=\{token\("size\.card"\)\}[^>]* fill="\{md\.sys\.color\.primary\}"/);
  assert.match(text, /spring: "\{move\.in\}"/);
  // a colour that moves is written as what it is on the way
  assert.doesNotMatch(text, /brand\.blue/);
  // the token TASTE.md had over the file's is the one the film was drawn with
  const now = JSON.parse(read('design/tokens.json'));
  assert.equal(now.brand.red.$value, '#c00000');
  assert.equal(now.brand.ink.$extensions.dark, '#f0f0f0');
  assert.deepEqual({ ...now, brand: 0 }, { ...tokens, brand: 0 });
  assert.equal(read('TASTE.md'), `---\nextends: moga\nmaxHold: 4\n---\n\nInk on paper.\n`);
  assert.deepEqual((await compileTsx(dir, 'compositions/film.tsx')).diagnostics, []);
  // changing it changes the film
  await registry.run('put_token', { ref: '{brand.red}', type: 'color', value: '#00ff00' }, ctx);
  assert.equal(ctx.project.tokens().brand && MG.flattenTokens(ctx.project.tokens())['brand.red']!.value, '#00ff00');

  await registry.run('undo', {}, ctx);
  await revertConversion(ctx);
  assert.deepEqual([read('compositions/film.json'), read('TASTE.md'), JSON.parse(read('design/tokens.json'))], [was, taste, tokens]);
});

test('the JSON assets go aside with the compositions, and going back to before it from history puts them back', async () => {
  const dir = jsonProject('tobs');
  const ctx = createContext(dir);
  const assets = ls(dir, 'assets');
  assert.ok(assets.length);
  await registry.run('convert_project', {}, ctx);
  assert.deepEqual(ls(dir, 'assets'), []);
  assert.deepEqual(ls(dir, 'archive/json/assets'), assets);
  assert.deepEqual(ctx.project.list('assets'), []);
  await revertConversion(ctx);
  assert.deepEqual(ls(dir, 'assets'), assets);
  // a project converted before the assets went aside: converting again sets only them aside
  await registry.run('convert_project', {}, ctx);
  for (const f of assets) fs.renameSync(path.join(dir, 'archive/json/assets', f), path.join(dir, 'assets', f));
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(r.converted, []);
  assert.deepEqual(ls(dir, 'assets'), []);
  assert.deepEqual(ls(dir, 'archive/json/assets'), assets);
});

test('a composition with a TSX file of its name stays in JSON; one that would not compile changes nothing', async () => {
  const dir = jsonProject('launch');
  const ctx = createContext(dir);
  fs.writeFileSync(
    path.join(dir, 'compositions/showcase.tsx'),
    'export default (\n  <Composition id="showcase" width={320} height={180} fps={30} duration={1} />\n);\n',
  );
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(r.skipped, [{ composition: 'showcase', why: 'compositions/showcase.tsx is already there' }]);
  assert.ok(fs.existsSync(path.join(dir, 'compositions/showcase.json')));

  // a number parameter given words: its TSX would not compile
  const bad = jsonProject('components');
  const showcase = path.join(bad, 'compositions/showcase.json');
  fs.writeFileSync(showcase, fs.readFileSync(showcase, 'utf8').replace('"target": 12480', '"target": "many"'));
  const before = ls(bad, 'compositions');
  const config = fs.readFileSync(path.join(bad, 'moga.json'), 'utf8');
  await assert.rejects(registry.run('convert_project', {}, createContext(bad)), /would not compile, so nothing was changed/);
  assert.deepEqual(ls(bad, 'compositions'), before);
  assert.equal(fs.readFileSync(path.join(bad, 'moga.json'), 'utf8'), config);
  assert.deepEqual(ls(bad, 'archive/json/compositions'), []);
});

test('a project a program opens is converted before its first operation; a test or a script opening it is not', async () => {
  const dir = jsonProject('launch');
  await registry.run('read_tsx', {}, createContext(dir));
  assert.ok(fs.existsSync(path.join(dir, 'compositions/showcase.json')));
  const opened = createContext(dir, { opened: true });
  // two calls at once wait for one conversion
  const [a, b] = (await Promise.all([registry.run('read_tsx', {}, opened), registry.run('read_tsx', {}, opened)])) as { compositions: string[] }[];
  assert.deepEqual(a, b);
  assert.ok(a!.compositions.includes('compositions/showcase.tsx'));
  assert.ok(!fs.existsSync(path.join(dir, 'compositions/showcase.json')));
  const log = (await registry.run('history', {}, opened)) as { message: string }[] | { commits: { message: string }[] };
  assert.match(JSON.stringify(log), /convert_project/);
});

test('a TSX project of format 1.0 is written in the format of today once: its clock groups gone, its notes on what they held, going back to before it stays in that format', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'old' }));
  const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Group id="dot@time" start={1} duration={2}>
      <Ellipse id="dot" w={[{ at: 1, value: 10 }, { at: 2, value: 40 }]} h={10} fill="#fff" />
    </Group>
  </Composition>
);
`;
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  await registry.run('add_note', { composition: 'film', t: 1.5, element: 'dot@time/dot', text: 'too small' }, ctx);
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(r.migrated, { from: '1.0', to: FORMAT, files: ['compositions/film.tsx'] });
  const now = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  const dot = parseTsx(now).root[0]!.children[0]!;
  // its keys counted from the clock group's start, which is its own now
  assert.deepEqual([dot.id, dot.attrs.start, dot.attrs.duration, dot.attrs.w], ['dot', '{1}', '{2}', '{[{at: 1, value: 10}, {at: 2, value: 40}]}']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, FORMAT);
  const [note] = (await registry.run('list_notes', { composition: 'film' }, ctx)) as { targets: { element?: string }[] }[];
  assert.equal(note!.targets[0]!.element, 'film/dot');
  // once
  assert.equal(((await registry.run('convert_project', {}, ctx)) as Converted).migrated, undefined);
  await revertConversion(ctx);
  // back to before it is the project as it was then, in the format of now
  assert.equal(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), now);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, FORMAT);
});

const errorsIn = (all: { severity: string; message: string }[]) => all.filter((d) => d.severity === 'error').map((d) => d.message);

test('a TSX project of format 2.0 keeps its groups as folders: what they did goes to layers and files, and its notes follow', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'two', format: '2.0' }));
  const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Group id="badge" x={40} opacity={0.5}>
      <Rect id="plate" w={10} h={10} fill="#fff" />
      <Rect id="mark" w={4} h={4} fill="#f00" />
    </Group>
    <Group id="stage" x={40}>
      <Group id="in" y={5}>
        <Rect id="late" start={1} duration={1} w={10} h={10} fill="#fff" />
        <Rect id="soon" w={10} h={10} fill="#fff" />
      </Group>
    </Group>
  </Composition>
);
`;
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  for (const element of ['badge', 'stage', 'stage/in/late']) await registry.run('add_note', { composition: 'film', t: 1.5, element, text: element }, ctx);
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.migrated?.files.at(-1), 'compositions/film.tsx');
  const [badge, stage] = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!.children;
  assert.equal(badge!.tag, 'Layer');
  // the picture compiles, and nothing is left on a group
  assert.deepEqual(errorsIn((await compileTsx(dir, 'compositions/film.tsx')).diagnostics), []);
  type Said = { text: string; targets: { element?: string; kind?: string }[]; placed?: { gone?: unknown } };
  const notes = (await registry.run('list_notes', { composition: 'film' }, ctx)) as Said[];
  const on = (text: string) => notes.find((n) => n.text === text)!;
  assert.deepEqual(on('badge').targets, [{ element: 'film/badge', kind: 'Layer' }]);
  assert.deepEqual(on('stage').targets, [{ element: 'film/stage', kind: stage!.tag }]);
  assert.match(on('stage/in/late').targets[0]!.element!, /^film\/stage\/(.+\/)?late$/);
  await revertConversion(ctx);
  // back to before it is the project as it was then, in the format of now
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, FORMAT);
  assert.deepEqual(errorsIn((await compileTsx(dir, 'compositions/film.tsx')).diagnostics), []);
});

test('an older version of a project converted since is drawn, copied from and gone back to in the format of now', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-older-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'older', format: '2.0' }));
  const rel = 'compositions/film.tsx';
  const film = (fill: string) => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={10} h={10} fill="${fill}" />
      <Text id="name" text="Hi" size={12} color="#fff" />
    </Group>
    <Rect id="dot" x={9} w={4} h={4} fill="#0f0" />
  </Composition>
);
`;
  const text = () => fs.readFileSync(path.join(dir, rel), 'utf8');
  const project = () =>
    (fs.readdirSync(path.join(dir, 'compositions'), { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .sort()
      .map((f) => [f, fs.readFileSync(path.join(dir, 'compositions', f), 'utf8')]);
  fs.writeFileSync(path.join(dir, rel), film('#abcdef'));
  const ctx = createContext(dir);
  const run = (op: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(op, input, ctx);
  const older = (await run('snapshot', { name: 'older' })).id as string;
  await run('convert_project');
  const then = project();
  await run('delete_elements', { composition: 'film', elements: ['card'] });
  assert.doesNotMatch(JSON.stringify(project()), /#abcdef/);

  // the compare's picture of it
  const { entry, files } = sourceFiles(path.join(dir, rel), { root: dir, read: versionSource(ctx.project, older) });
  const drawn = await compileTsxSources(entry, files);
  assert.deepEqual(errorsIn(drawn.diagnostics), []);
  assert.match(JSON.stringify(files), /#abcdef/);
  // copied from
  await run('paste_elements', { composition: 'film', elements: ['card'], fromVersion: older, at: 0 });
  assert.match(text(), /id="card/);
  assert.deepEqual(errorsIn((await compileTsx(dir, rel)).diagnostics), []);
  // gone back to, its composition alone and whole
  await run('restore', { commit: older, paths: [rel] });
  assert.deepEqual(project(), then);
  await run('delete_elements', { composition: 'film', elements: ['card'] });
  await run('restore', { commit: older });
  assert.deepEqual(project(), then);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, FORMAT);
});

test("a TSX project of format 2.0 is written in today's once: a text without a width stands where it stood", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'two', format: '2.0' }));
  const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Text id="one" text="Left" x={160} y={40} align="left" />
    <Text id="two" text={"Two\\nlines"} x={160} y={120} align="right" />
    <Text id="boxed" text="Boxed" x={160} y={160} w={200} align="left" />
  </Composition>
);
`;
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(r.migrated, {
    from: '2.0',
    to: FORMAT,
    files: ['compositions/film.tsx'],
  });
  const [one, two, boxed] = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!.children;
  assert.equal(one!.attrs.align, undefined);
  assert.deepEqual([two!.attrs.align, two!.attrs.anchorX], ['"right"', '"50%"']);
  assert.deepEqual([boxed!.attrs.align, boxed!.attrs.anchorX], ['"left"', undefined]);
  assert.equal(((await registry.run('convert_project', {}, ctx)) as Converted).migrated, undefined);
});

/** A project of format 2.0 with texts the move to today's changes, in a folder of its own. */
function twoPointOh(format = '2.0', more: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'two', format, ...more }));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Text id="one" text="Left" x={160} y={40} align="left" />
    <Text id="two" text={"Two\\nlines"} x={160} y={120} align="right" />
  </Composition>
);
`,
  );
  return dir;
}

const cli = (dir: string, ...args: string[]) =>
  promisify(execFile)(process.execPath, [path.join(REPO, 'cli/moga.ts'), ...args, '--project', dir, '--json'], {
    env: { PATH: process.env.PATH!, HOME: process.env.HOME!, MOGA_HOME: process.env.MOGA_HOME!, TMPDIR: process.env.TMPDIR ?? '' },
  });

test("a command on a 2.0 project moves it to today's first, so it draws what the Studio would", async () => {
  const opened = twoPointOh();
  await registry.run('convert_project', {}, createContext(opened));
  const dir = twoPointOh();
  await cli(dir, 'lint', '--input', JSON.stringify({ composition: 'film' })).catch((e: { stdout?: string }) => e);
  assert.equal(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), fs.readFileSync(path.join(opened, 'compositions', 'film.tsx'), 'utf8'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, FORMAT);
});

test('a project a newer MOGA wrote is neither moved nor marked older, and says why', async () => {
  const dir = twoPointOh('9.0');
  const film = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  await assert.rejects(registry.run('convert_project', {}, createContext(dir)), /format 9\.0, newer than this MOGA/);
  await assert.rejects(cli(dir, 'lint', '--input', JSON.stringify({ composition: 'film' })), /format 9\.0, newer than this MOGA/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, '9.0');
  assert.equal(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), film);
});

test("a read-only copy of a 2.0 project is read and drawn as today's in memory, and nothing on disk changes", async () => {
  const opened = twoPointOh();
  await registry.run('convert_project', {}, createContext(opened));
  const moved = fs.readFileSync(path.join(opened, 'compositions', 'film.tsx'), 'utf8');
  // a view of a public link: nothing in it may change (ops/live-sync.ts readOnlyWhy)
  const view = {
    hub: 'https://hub.invalid',
    token: 't',
    project: 'p',
    name: 'two',
    include: [],
    allow_copy: false,
    allow_download: false,
    size: 0,
    opened: '',
  };
  const dir = twoPointOh('2.0', { view });
  const film = path.join(dir, 'compositions', 'film.tsx');
  const before = [fs.readFileSync(film, 'utf8'), fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')];
  // what the engine is given (the preview, a render, the stage page)
  const { entry, files } = sourceFiles(film);
  assert.equal(files[entry], moved);
  assert.equal(JSON.parse(Object.entries(files).find(([k]) => k.endsWith('/moga.json'))![1]).format, FORMAT);
  // what the editor reads (info, the timeline, the code panel)
  const read = readTsx(dir, 'compositions/film.tsx');
  assert.equal(read.text, moved);
  assert.equal(read.tree.root[0]!.children.find((c) => c.id === 'one')!.attrs.align, undefined);
  // a command runs instead of being refused
  const ran = await cli(dir, 'lint', '--input', JSON.stringify({ composition: 'film' }));
  assert.equal(JSON.parse(ran.stdout).errors, 0);
  assert.match(ran.stderr, /read as 4\.0 in memory/);
  assert.deepEqual([fs.readFileSync(film, 'utf8'), fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')], before);
});

test('a view of a project whose groups become files reads and draws those files, though they are not on disk', async () => {
  const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Group id="card" x={40} opacity={0.5}>
      <Text id="label" text={"Two\\nlines"} align="right" />
      <Rect id="plate" start={0.5} w={(t) => size("label").w} h={10} fill="#fff" />
    </Group>
  </Composition>
);
`;
  const made = (more: Record<string, unknown> = {}) => {
    const dir = twoPointOh('2.0', more);
    fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
    return dir;
  };
  const opened = made();
  await registry.run('convert_project', {}, createContext(opened));
  const files = tsxFiles(opened);
  assert.ok(files.length > 1, 'the group is in a file of its own');
  const view = made({ view: viewOf('two') });
  const drawn = sourceFiles(path.join(view, 'compositions', 'film.tsx')).files;
  assert.deepEqual(tsxFiles(view), files);
  for (const f of files) {
    const text = fs.readFileSync(path.join(opened, f), 'utf8');
    assert.equal(readTsx(view, f).text, text);
    assert.equal(drawn[path.join(view, f)], text);
  }
  const { tree } = readTsx(view, 'compositions/film.tsx');
  assert.equal(tree.importErrors, undefined);
  assert.deepEqual(Object.keys(tree.definitions ?? {}), Object.keys(readTsx(opened, 'compositions/film.tsx').tree.definitions ?? {}));
  assert.deepEqual(ls(view, 'compositions'), ['film.tsx']);
  assert.ok(!fs.existsSync(path.join(view, 'compositions', 'film')));
});

/** A project of `format` whose composition places a component of its own (components/label.tsx) that the move to
 * today's format changes. */
function withComponent(format: string, component: string, more: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.mkdirSync(path.join(dir, 'components'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'kit', format, ...more }));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    `import Label from '../components/label.tsx';
export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Label id="l" />
  </Composition>
);
`,
  );
  fs.writeFileSync(path.join(dir, 'components', 'label.tsx'), component);
  return dir;
}

/** A component in each older format, and what the move to today's makes of it. */
const COMPONENTS: [string, string, (moved: string) => void][] = [
  [
    '1.0',
    `export default function Label() {
  return (
    <Group id="card">
      <Group id="dot@time" start={1} duration={2}>
        <Ellipse id="dot" w={[{ at: 1, value: 10 }, { at: 2, value: 40 }]} h={10} fill="#fff" />
      </Group>
    </Group>
  );
}
`,
    // its clock group gone, its keys counted from the dot's own start
    (moved) => assert.match(moved, /<Group id="card">\s*<Ellipse id="dot"[^>]*start=\{1\}[^>]*\/>\s*<\/Group>/),
  ],
  [
    '2.0',
    `export default function Label() {
  return <Text id="t" text="Left" x={10} y={10} align="left" />;
}
`,
    // a one-line text without a width drops the align that did nothing before 4.0
    (moved) => assert.match(moved, /<Text id="t" text="Left" x=\{10\} y=\{10\} \/>/),
  ],
];

const viewOf = (name: string) => ({
  hub: 'https://hub.invalid',
  token: 't',
  project: 'p',
  name,
  include: [],
  allow_copy: false,
  allow_download: false,
  size: 0,
  opened: '',
});

test("a project's own components move with it to today's format: when it is opened, read from a read-only copy, and imported", async () => {
  for (const [format, component, check] of COMPONENTS) {
    // opened (convert_project, as opening it runs it)
    const opened = withComponent(format, component);
    const r = (await registry.run('convert_project', {}, createContext(opened))) as Converted;
    assert.ok(r.migrated?.files.includes('components/label.tsx'), `${format}: ${JSON.stringify(r.migrated)}`);
    const moved = fs.readFileSync(path.join(opened, 'components', 'label.tsx'), 'utf8');
    check(moved);
    assert.equal(JSON.parse(fs.readFileSync(path.join(opened, 'moga.json'), 'utf8')).format, FORMAT);

    // a read-only copy: drawn as moved, nothing on disk changes
    const view = withComponent(format, component, { view: viewOf('kit') });
    const { files } = sourceFiles(path.join(view, 'compositions', 'film.tsx'));
    assert.equal(Object.entries(files).find(([k]) => k.endsWith('/components/label.tsx'))?.[1], moved, format);
    assert.equal(fs.readFileSync(path.join(view, 'components', 'label.tsx'), 'utf8'), component);
    // drawn in another language, its translations come beside the moved files
    const words = JSON.stringify({ film: {} });
    fs.mkdirSync(path.join(view, 'locales'));
    fs.writeFileSync(path.join(view, 'locales', 'zh.json'), words);
    const said = sourceFiles(path.join(view, 'compositions', 'film.tsx'), undefined, 'zh').files;
    assert.equal(Object.entries(said).find(([k]) => k.endsWith('/locales/zh.json'))?.[1], words, format);
    assert.equal(Object.entries(said).find(([k]) => k.endsWith('/components/label.tsx'))?.[1], moved, format);

    // imported into a project of today's format: the component comes in moved
    const src = withComponent(format, component);
    const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
    fs.mkdirSync(path.join(dst, 'compositions'));
    fs.writeFileSync(path.join(dst, 'moga.json'), JSON.stringify({ name: 'here', format: FORMAT }));
    const got = copyInto(createContext(src).project, createContext(dst).project, 'compositions', 'film');
    assert.deepEqual(got.components, ['components/label.tsx'], format);
    assert.equal(fs.readFileSync(path.join(dst, 'components', 'label.tsx'), 'utf8'), moved, format);
    // a second import finds the same component here, not a different one
    assert.deepEqual(copyInto(createContext(src).project, createContext(dst).project, 'compositions', 'film').warnings, [], format);
  }
});

test("an agent on a cloud project of format 2.0 edits it by today's rules only once it is moved, reads it as today's, and a newer one is refused", async (t) => {
  const old = process.env.MOGA_ENGINE_ROOT;
  process.env.MOGA_ENGINE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-calls-'));
  t.after(() => {
    if (old === undefined) delete process.env.MOGA_ENGINE_ROOT;
    else process.env.MOGA_ENGINE_ROOT = old;
  });
  const film = 'compositions/film.tsx';
  const files: Files = {
    'moga.json': { name: 'two', format: '2.0' },
    [film]: parseFile(film, fs.readFileSync(path.join(twoPointOh(), film), 'utf8')),
  };
  // a read is of the project as today's reads it, and sends nothing
  const read = await runOn(files, 'read_tsx', { path: film });
  assert.deepEqual(read.changes, []);
  assert.doesNotMatch((read.result as { text: string }).text, /align="left"/);
  // an edit sends the move with it, so its left alignment, written by today's rules, is kept
  const card = `export default (
  <Composition id="card" width={320} height={180} fps={30} duration={1}>
    <Text id="t" text="Left" x={10} y={10} align="left" />
  </Composition>
);
`;
  const { changes } = await runOn(files, 'put_composition', { name: 'card', tsx: card });
  applyAll(files, changes);
  assert.equal((files['moga.json'] as { format: string }).format, FORMAT);
  assert.doesNotMatch(formatFile(film, files[film]), /align="left"/);
  // its owner opens it
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  for (const [rel, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), formatFile(rel, v));
  }
  await registry.run('convert_project', {}, createContext(dir));
  const t4 = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'card.tsx'), 'utf8')).root[0]!.children[0]!;
  assert.equal(t4.attrs.align, '"left"');
  // a project a newer MOGA wrote is neither read nor edited by these rules
  const newer = { ...files, 'moga.json': { name: 'two', format: '9.0' } };
  await assert.rejects(runOn(newer, 'read_tsx', { path: film }), /format 9\.0, newer than this version of MOGA/);
  await assert.rejects(
    runOn(newer, 'put_composition', { name: 'more', tsx: card.replace('"card"', '"more"') }),
    /format 9\.0, newer than this version of MOGA/,
  );
});

test('a project whose files are not read yet is not taken for one with nothing in JSON', async () => {
  // the web version reads only a project's moga.json until an operation needs the rest; the start screen's operations
  // come before that, and what they decided held for the whole visit (issue #2413)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-unread-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'unread', format: FORMAT, compositionFiles: true }));
  let unread = true;
  const ctx: Context = { ...createContext(dir, { opened: true }), unread: () => unread };
  await registry.run('list_projects', {}, ctx);
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(
    path.join(dir, 'compositions/card.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 320, height: 180, fps: 30, duration: 1 },
      elements: [{ id: 'box', type: 'shape', props: { w: 20, h: 20, fill: '#fff' } }],
    }),
  );
  unread = false;
  await registry.run('info', {}, ctx);
  assert.deepEqual(ls(dir, 'compositions'), ['card.tsx']);
  assert.deepEqual(ls(dir, 'archive/json/compositions'), ['card.json']);
});
