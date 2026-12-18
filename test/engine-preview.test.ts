// The preview through the engine loads a composition's source and every file it imports (ops/engine-preview.ts), by
// path as the Wasm engine's loadFiles resolves them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../ops/tsx-parse.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { pickable, referencePreview, sourceFiles } from '../ops/engine-preview.ts';
import type { Compiled } from '../core/types.ts';

test('a converted composition comes with every component it imports, the packs included', () => {
  const main = path.join(import.meta.dirname, '../engine/fixture/projects/sample/moga-promo.tsx');
  const { entry, files } = sourceFiles(main);
  assert.ok(entry.endsWith('/engine/fixture/projects/sample/moga-promo.tsx'));
  assert.ok(files[entry]?.includes('<Composition'));
  const keys = Object.keys(files);
  assert.ok(keys.some((k) => k.endsWith('/engine/fixture/projects/sample/el-ch1.tsx')));
  assert.ok(keys.some((k) => k.endsWith('/engine/library/m3e/circle.tsx')));
  // forward slashes and no `..`: the engine joins an import onto its importer's path
  assert.ok(keys.every((k) => !k.includes('\\') && !k.includes('/../')));
});

test('the engine page can pick each element of a scene, named with its scene', () => {
  const compiled = {
    groups: [
      { id: '', layers: [] },
      { id: 'opening', layers: [{ id: 'title' }, { id: 'logo' }] },
      { id: 'close', layers: [{ id: 'end' }] },
    ],
  } as unknown as Compiled;
  assert.deepEqual(pickable(compiled), { title: 'opening', logo: 'opening', end: 'close' });
});

test('a reference video is a composition of its own size, rate and length that draws it whole, its file named from the project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ref-'));
  fs.mkdirSync(path.join(dir, 'media'));
  const clip = path.join(dir, 'media', 'clip.mp4');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x180:rate=25:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=duration=2',
    '-shortest',
    '-pix_fmt',
    'yuv420p',
    clip,
  ]);
  const { entry, files } = referencePreview(dir, 'media/clip.mp4', []);
  const text = files[entry]!;
  assert.match(text, /<Composition id="reference" width=\{320\} height=\{180\} fps=\{25\} duration=\{2(\.\d+)?\}>/);
  // named from the project, as the engine's sound track then names its sound, which the stage server reads
  assert.match(text, /<Video id="reference-video" src=\{"media\/clip\.mp4"\} x=\{160\} y=\{90\} w=\{320\} h=\{180\} \/>/);
  // an absolute path outside the project is drawn only when the project links it
  assert.throws(() => referencePreview(dir, path.join(os.tmpdir(), 'elsewhere.mp4'), []), /not linked/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Studio passes the local HTML declarations to the engine, including imported components and pinned sources', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-page-source-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entry = 'compositions/card.tsx';
  const rel = 'packages/@demo/page/deps/card.html';
  const file = path.join(dir, entry);
  const files: Record<string, string> = {
    'moga.json': '{"packages":{"@demo/page":{}}}',
    [entry]:
      'import Card from "@demo/page/card.tsx";\nexport default (<Composition id="shot" width={320} height={180} duration={1} fps={24}><Card id="sample" /></Composition>);',
    'packages/@demo/page/card.tsx': 'export default function Card() { return (<Html id="page" src="packages/@demo/page/deps/card.html" w={320} h={180} />); }',
    [rel]: '<script type="application/moga+json">{"params":{"label":{"type":"string","default":"Hello"}}}</script>',
  };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const page = path.join(dir, rel).split(path.sep).join('/');
  assert.equal(sourceFiles(file).files[page], files[rel]);
  const props = await tsxProps(dir, entry, 'sample/page', 0);
  assert.ok(Array.isArray(props), JSON.stringify(props));
  assert.equal(props.find((p) => p.name === 'param:label')?.value, 'Hello');
  const pinned = () =>
    sourceFiles(file, {
      root: dir,
      read: (name) => {
        if (!(name in files)) throw Error(name);
        return files[name]!;
      },
    });
  files[rel] = files[rel]!.replace('Hello', 'Earlier');
  assert.equal(pinned().files[page], files[rel]);
  delete files[rel];
  assert.equal(pinned().files[page], undefined);
  const component = 'packages/@demo/page/card.tsx';
  files[component] = files[component]!.replace(rel, '../other.html');
  files['../other.html'] = 'outside';
  assert.ok(!Object.keys(pinned().files).some((k) => k.endsWith('.html')));
  if (process.platform === 'win32') return; // creating a symlink can require administrator privileges
  fs.writeFileSync(path.join(dir, component), files[component]!.replace('../other.html', 'pages/not-linked.html'));
  fs.mkdirSync(path.join(dir, 'pages'));
  fs.symlinkSync(path.join(dir, rel), path.join(dir, 'pages/not-linked.html'));
  assert.ok(!Object.keys(sourceFiles(file).files).some((k) => k.endsWith('.html')));
});
