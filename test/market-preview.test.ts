// The market preview's documents (ops/market-preview.ts): a bundle's composition read from a throwaway copy under the
// MOGA home's cache, with its component and nested composition, its pictures kept, nothing of it in the open project
// and no download counted; a component's from the Hub's own live preview. Against the Worker in this process.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { cacheRoot, KEEP } from '../ops/market-preview.ts';
import { packSource } from '../ops/source-packages.ts';
import { publish } from '../ops/hub.ts';
import { marketSource } from '../ops/market-source.ts';
import { sha } from '../ops/package-format.ts';
import { readLayer } from '../studio/features/market-stage-target.ts';
import { seeded } from './large-project.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());
const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

const SCHEMA = { title: 'Score tile', type: 'object', properties: { value: { type: 'number', default: 1 } } };

test("a bundle's composition and a component are previewed from the Hub, nothing coming into the project", async () => {
  const a = createContext(tmpProject());
  const c = path.join(a.project.dir, 'components', 'score-tile');
  fs.mkdirSync(c, { recursive: true });
  fs.writeFileSync(path.join(c, 'component.js'), `export default class extends HTMLElement { renderAt(t, p) { this.textContent = 'S ' + p.value; } }\n`);
  fs.writeFileSync(path.join(c, 'schema.json'), JSON.stringify(SCHEMA));
  fs.mkdirSync(path.join(a.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(a.project.dir, 'media', 'logo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  const doc = (title: string, elements: unknown[]) => ({ version: 2, meta: { title, width: 1920, height: 1080, fps: 30 }, elements });
  const write = (name: string, d: unknown) => fs.writeFileSync(path.join(a.project.dir, 'compositions', `${name}.json`), JSON.stringify(d));
  write('end-card', doc('End card', [{ id: 'logo', type: 'image', start: 0, end: 2, props: { src: '/media/logo.png', x: 960, y: 540, w: 200, h: 200 } }]));
  write(
    'score-reel',
    doc('Score reel', [
      { id: 'tile', type: 'component', start: 0, end: 3, props: { tag: 'score-tile', x: 960, y: 540, w: 400, h: 200 }, attrs: { value: 3 } },
      { id: 'end', type: 'composition', start: 3, end: 5, props: { composition: 'end-card', x: 960, y: 540, w: 1920, h: 1080 } },
    ]),
  );
  await run(a, 'hub_publish', { items: [{ kind: 'composition', name: 'score-reel' }], version: '1.0.0', name: 'score-reel', preview: false });

  const b = createContext(tmpProject());
  const before = { compositions: b.project.list('compositions'), files: fs.readdirSync(b.project.dir).sort() };
  const downloads = async () => (await run(b, 'hub_info', { name: 'score-reel' })).imports;
  const was = await downloads();

  const reel = await run(b, 'market_preview', { name: 'score-reel', item: 'composition:score-reel' });
  assert.equal(reel.kind, 'composition');
  assert.equal(reel.duration, 5);
  assert.deepEqual(
    reel.doc.elements.map((e: any) => e.id),
    ['tile', 'end'],
  );
  // what it draws comes with it: its component's code, the nested composition, the picture's path
  assert.ok(reel.doc.components?.['score-tile'], 'its component is on the stage');
  assert.ok(reel.doc.precomps?.['end-card'], 'the composition it nests is on the stage');
  assert.ok(reel.tokens && typeof reel.tokens === 'object');

  // nothing of it in the open project, and no download counted
  assert.deepEqual(b.project.list('compositions'), before.compositions);
  assert.deepEqual(fs.readdirSync(b.project.dir).sort(), before.files);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await downloads(), was, 'a preview is no download');
  // the copy is in the cache, one folder per version
  assert.equal(fs.readdirSync(cacheRoot()).length, 1);
  // asked again, it is read from the cache
  assert.deepEqual((await run(b, 'market_preview', { name: 'score-reel', item: 'composition:end-card' })).doc.elements[0].id, 'logo');

  // a component: the Hub's live preview of its package
  const tile = await run(b, 'market_preview', { name: 'score-reel', item: 'component:score-tile' });
  assert.equal(tile.kind, 'component');
  assert.ok(tile.doc.components?.['score-tile']);
  await assert.rejects(run(b, 'market_preview', { name: 'score-reel', item: 'component:nope' }), /no component "nope"/);
  await assert.rejects(run(b, 'market_preview', { name: 'score-reel', item: 'skill:x' }), /component:<tag> or composition:<name>/);
  assert.ok(KEEP >= 1);
});

test('the Marketplace rejects an unreviewed page even at the expected path', async (t) => {
  const { marketDevice } = await import('../ops/market-source.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-page-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pages = path.join(dir, 'packages/@moga/product-ui/pages');
  fs.mkdirSync(pages, { recursive: true });
  fs.writeFileSync(path.join(pages, 'device-3d.html'), '<!doctype html><script>throw 1</script>');
  assert.equal(marketDevice(dir), undefined);
});

test('the engine draws a Hub item from its source, converted in the throwaway copy as an older project is', async () => {
  const a = createContext(tmpProject());
  const c = path.join(a.project.dir, 'components', 'flag-tile');
  fs.mkdirSync(c, { recursive: true });
  fs.writeFileSync(path.join(c, 'component.js'), `export default class extends HTMLElement { renderAt(t, p) { this.textContent = 'F ' + p.value; } }\n`);
  fs.writeFileSync(path.join(c, 'schema.json'), JSON.stringify({ ...SCHEMA, title: 'Flag tile' }));
  const doc = (title: string, elements: unknown[]) => ({ version: 2, meta: { title, width: 1280, height: 720, fps: 30 }, elements });
  fs.writeFileSync(
    path.join(a.project.dir, 'compositions', 'plain-card.json'),
    JSON.stringify(doc('Plain card', [{ id: 'card', type: 'rect', start: 0, end: 2, props: { x: 640, y: 360, w: 400, h: 200, fill: '#3366ff' } }])),
  );
  await run(a, 'hub_publish', {
    items: [
      { kind: 'composition', name: 'plain-card' },
      { kind: 'component', name: 'flag-tile' },
    ],
    version: '1.0.0',
    name: 'plain-card',
    preview: false,
  });
  const before = fs.readdirSync(a.project.dir).sort();
  const card = await marketSource('plain-card', 'composition:plain-card', 'dark');
  assert.ok(!('skipped' in card.source), JSON.stringify(card.source));
  const files = (card.source as { entry: string; files: Record<string, string> }).files;
  const entry = files[(card.source as { entry: string }).entry]!;
  assert.match(entry, /<Composition[^>]*width=\{1280\}/);
  assert.match(entry, /<Rect id="card"/);
  assert.match(entry, /theme="dark"/);
  // in the cache's copy, never the open project
  assert.ok(card.dir.startsWith(cacheRoot()));
  assert.deepEqual(fs.readdirSync(a.project.dir).sort(), before);
  // a component, framed as look frames it; one that builds its own DOM is a page the engine shows (<Html>)
  const tile = await marketSource('plain-card', 'component:flag-tile');
  assert.ok(!('skipped' in tile.source), JSON.stringify(tile.source));
  const t = tile.source as { entry: string; files: Record<string, string> };
  assert.match(t.files[t.entry]!, /<Html[^>]*src="pages\/flag-tile\/index.html"/);
  assert.ok(fs.existsSync(path.join(tile.dir, 'pages/flag-tile/component.js')));
  assert.deepEqual(fs.readdirSync(path.join(tile.dir, 'compositions')), ['flag-tile.tsx']);
  await assert.rejects(marketSource('plain-card', 'component:nope'), /no item component:nope/);
  await assert.rejects(marketSource('plain-card', 'skill:x'), /component:<tag> or composition:<name>/);
});

test('a source layer opens with the same local clock and node graph as its market preview', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-clock-'));
  const layer = `export const meta = {"preview":{"duration":4,"fps":24}};
export const params = {};
export default function Orbit() {
  return <Layer id="orbit" rotate={[{at:0,value:0},{at:3,value:270}]}>
    <Star id="star" points={4} radius={60} inner={0.3} fill="#ff9900" />
    <Draw id="ink" in={[ref('star')]} />
    <Output id="out" in={ref('ink')} />
  </Layer>;
}`;
  fs.writeFileSync(path.join(folder, 'orbit.tsx'), layer);
  const { bytes } = packSource(folder, { name: '@demo/orbit', version: '1.0.0', title: 'Orbit', description: 'Orbit' });
  await publish(bytes);
  const { source } = await marketSource('@demo/orbit', 'component:orbit', 'dark');
  assert.ok(!('skipped' in source));
  assert.ok(source.files[source.entry]!.includes('duration={4} fps={24} theme="dark"'));
  assert.ok(Object.values(source.files).includes(layer));
  const opened = await run(createContext(tmpProject()), 'open_pack', { data: Buffer.from(bytes).toString('base64') });
  const text = (f: string) => fs.readFileSync(path.join(opened.dir, f), 'utf8');
  assert.ok(text('compositions/orbit.tsx').includes('duration={4} fps={24}'));
  assert.equal(text('packages/@demo/orbit/orbit.tsx'), layer);
});

test('the market sends only the reviewed device page, never a modified cache copy or a sibling', async () => {
  const name = '@moga/product-ui';
  const root = path.resolve(import.meta.dirname, '../engine/library/product-ui');
  const { bytes } = packSource(root, { name, version: '2.0.0', title: 'Devices', description: 'Devices' });
  await publish(bytes);
  const load = () => marketSource(name, 'component:device-3d', 'light');
  const first = await load();
  assert.ok(first.deviceHtml?.includes('application/moga+json'));
  assert.equal((await marketSource(name, 'component:toast-note', 'light')).deviceHtml, undefined);
  fs.writeFileSync(path.join(first.dir, 'packages', name, 'pages/device-3d.html'), '<script>throw 1</script>');
  assert.equal((await load()).deviceHtml, undefined);
});

test('native market previews a source package in isolation and keeps each theme', async () => {
  const { bytes } = packSource(path.resolve(import.meta.dirname, '../engine/library/callouts'), {
    name: '@demo/notes',
    version: '1.0.0',
    title: 'Notes',
    description: 'Notes',
  });
  await publish(bytes);
  const load = (theme: string) => marketSource('@demo/notes', 'component:arrow-note', theme);
  const [a, b] = await Promise.all([load('dark'), load('dark')]);
  assert.deepEqual(a, b);
  const light = await load('light');
  assert.notEqual(a.dir, light.dir);
  for (const [theme, r] of [
    ['dark', a],
    ['light', light],
  ] as const) {
    assert.ok(!('skipped' in r.source));
    const text = r.source.files[r.source.entry]!;
    assert.ok(text.includes('from "@demo/notes/arrow-note.tsx"'));
    assert.ok(text.includes(`theme="${theme}"`));
    assert.ok(Object.keys(r.source.files).some((k) => k.endsWith('packages/@demo/notes/arrow-note.tsx')));
    assert.deepEqual(fs.readdirSync(path.join(r.dir, 'compositions')), ['arrow-note.tsx']);
  }
  assert.deepEqual(await load('dark'), a);
  await assert.rejects(marketSource('@demo/notes', 'component:nope'), /no component/);
});

test('a package has a live preview: the Hub builds each component as MOGA does and sets it alone in a document', async () => {
  const user = createContext(tmpProject());
  const kit = createContext(tmpProject());
  const d = path.join(kit.project.dir, 'components', 'beat-dot');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'ease.ts'), 'export const ease = (t: number): number => t * t;\n');
  fs.writeFileSync(
    path.join(d, 'component.tsx'),
    "import { ease } from './ease.ts';\nexport default class extends HTMLElement {\n  renderAt(t: number, p: { size: number }) {\n    this.replaceChildren(<div style={`scale:${ease(t)}`}>{p.size}</div>);\n  }\n}\n",
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({
      title: 'Beat dot',
      description: 'A dot on the beat',
      'x-moga-label': 'green',
      'x-moga-icon': 'rocket',
      properties: { size: { type: 'number', default: 4, minimum: 1, maximum: 9, 'x-m3e-animatable': true } },
    }),
  );
  const r = await run(kit, 'hub_publish', { tag: 'beat-dot', version: '1.0.0', preview: false });
  const before = (await run(user, 'hub_search', { query: 'beat-dot' })).packages[0].imports;
  const buildsUrl = `${base}/v1/builds/${r.hash}`;
  const built = await fetch(buildsUrl);
  assert.equal(built.status, 200);
  assert.equal(built.headers.get('access-control-allow-origin'), '*');
  const builds = await built.json();
  assert.equal(builds.hash, r.hash);
  assert.equal(builds.format, 1);
  assert.equal(builds.tokens, undefined);
  assert.equal(builds.items[0].doc, undefined);
  assert.equal(builds.items[0].schema.properties.size.default, 4);
  assert.match(builds.items[0].code, /t \* t/);
  const res = await fetch(`${base}/v1/stage/${r.hash}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  const s = await res.json();
  assert.equal(s.name, 'beat-dot');
  const [item] = s.items;
  const tile = await run(user, 'market_preview', { name: 'beat-dot', item: 'component:beat-dot' });
  assert.deepEqual(tile.doc, item.doc);
  assert.deepEqual(tile.tokens, s.tokens);
  assert.equal(item.title, 'Beat dot');
  assert.deepEqual([item.label, item.icon], ['green', 'rocket'], 'its chip takes the label and icon its schema gives');
  const c = item.doc.components['beat-dot'];
  assert.match(c.code, /t \* t/, 'its own file is bundled in');
  assert.match(c.code, /__mogaH\("div"/, 'JSX makes DOM elements, as on the desktop');
  assert.doesNotMatch(c.code, /^import /m);
  assert.deepEqual(c.props.size, { type: 'number', default: 4 });
  assert.equal(item.doc.elements[0].props.tag, 'beat-dot');
  assert.deepEqual([item.doc.meta.width, item.doc.meta.height], [1920, 1080], 'a 16:9 frame');
  assert.deepEqual([item.doc.elements[0].props.w, item.doc.elements[0].props.h], [1920, 1080], 'unframed, it covers the frame');
  assert.deepEqual(item.doc.elements[0].anim, [], 'on its own clock: no prop is swept');
  assert.ok(s.tokens.md, 'the tokens a stage needs come with it');
  assert.equal(s.format, 3);
  assert.equal(c.code, builds.items[0].code);
  const key = `builds/1/${r.hash}.json`;
  assert.ok(bucket.keys().includes(key));
  assert.ok(!bucket.keys().includes(`stage/3/${r.hash}.json`));
  assert.deepEqual(await (await fetch(buildsUrl)).json(), builds);
  assert.equal((await run(user, 'hub_search', { query: 'beat-dot' })).packages[0].imports, before, 'looking is not importing');
  assert.equal((await fetch(`${base}/v1/stage/sha256-${'0'.repeat(64)}`)).status, 404);
  assert.equal((await fetch(`${base}/v1/builds/not-a-hash`)).status, 400);
  const oldKey = `stage/3/${r.hash}.json`;
  await bucket.put(oldKey, new TextEncoder().encode(JSON.stringify({ ...s, version: 'warm' })));
  assert.equal((await (await fetch(`${base}/v1/stage/${r.hash}`)).json()).version, 'warm');
  assert.deepEqual(await (await fetch(buildsUrl)).json(), builds);
  await run(kit, 'hub_unlist', { name: 'beat-dot' });
  for (const url of [buildsUrl, `${base}/v1/stage/${r.hash}`]) assert.equal((await fetch(url)).status, 410);
  await run(kit, 'hub_delete', { name: 'beat-dot' });
  assert.ok(!bucket.keys().includes(key));
  assert.ok(!bucket.keys().includes(oldKey));
  assert.equal((await fetch(buildsUrl)).status, 404);
});

test('only Marketplace placements get timed text, even after opening the same package', async (t) => {
  const name = '@moga/kinetic-type';
  const { bytes, manifest } = packSource(path.resolve(import.meta.dirname, '../engine/library/kinetic-type'), {
    name,
    version: '2.0.0',
    title: 'Type',
    description: 'Type',
  });
  await publish(bytes);
  const legacy = path.join(cacheRoot(), manifest.hash.slice(7, 23), 'tsx-dark', sha(JSON.stringify([name, 'preview-timing'])).slice(0, 16), 'compositions');
  fs.mkdirSync(legacy, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'keyword-captions.tsx'), 'stale');
  const first = await marketSource(name, 'component:keyword-captions', 'dark');
  const ctx = createContext(tmpProject());
  const opened = await run(ctx, 'open_pack', { data: Buffer.from(bytes).toString('base64') });
  const { createHandler, listen } = await import('../server/http.ts');
  const srv = await listen(createHandler(ctx.project, { registry, ctx, inTab: true }));
  t.after(() => new Promise<void>((resolve) => srv.close(() => resolve())));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api/engine-source?package=${name}`;
  const before = fs.readFileSync(path.join(ctx.project.dir, 'moga.json'));
  const random = seeded(2270);
  const requests: string[] = [];
  for (const tag of manifest.components) {
    const read = (dir: string) => fs.readFileSync(path.join(dir, 'compositions', tag + '.tsx'), 'utf8');
    const original = read(opened.dir);
    assert.ok(original.includes('<Sample id="item" x={960} y={540} />'));
    for (const theme of ['light', 'dark']) {
      const result = await marketSource(name, 'component:' + tag, theme);
      assert.ok(!('skipped' in result.source));
      const text = result.source.files[result.source.entry]!;
      assert.equal(text, read(result.dir));
      requests.push(base + '&item=component:' + tag + '&theme=' + theme);
      assert.ok(text.includes('theme="' + theme + '"'));
      if (tag === 'keyword-captions') assert.match(text, /units=.*Make.*info=.*0,0.6,1,1.*spans=.*0,6/);
      else if (tag === 'type-writer') assert.match(text, /text="trymoga.app" keys=.*0.72/);
      else assert.equal(text, original.replace('theme="light"', 'theme="' + theme + '"'));
      assert.equal(read(opened.dir), original);
    }
  }
  // Switch repeatedly between layers and themes with a warm browser cache from the previous placement.
  const card = { hash: manifest.hash, visibility: 'public', listed: true };
  const cache = new Map<string, Response>();
  for (const url of requests) cache.set(url + '&previewHash=' + manifest.hash, new Response('stale', { headers: { 'x-moga-preview-hash': manifest.hash } }));
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      open: async () => ({
        match: async (key: string) => cache.get(key)?.clone(),
        put: async (key: string, value: Response) => {
          cache.set(key, value);
        },
        keys: async () => [...cache.keys()],
        delete: async (key: string) => cache.delete(key),
      }),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'caches', previous);
    else Reflect.deleteProperty(globalThis, 'caches');
  });
  for (const url of [...requests, ...Array.from({ length: 24 }, () => requests[Math.floor(random() * requests.length)]!)]) {
    const params = new URL(url).searchParams;
    const expected = await marketSource(name, params.get('item')!, params.get('theme')!);
    assert.ok(!('skipped' in expected.source));
    const response = await readLayer(card, url, {});
    assert.equal(response.headers.get('x-moga-preview-hash'), manifest.hash);
    assert.deepEqual((await response.json()).files, expected.source.files);
  }
  assert.deepEqual(fs.readFileSync(path.join(ctx.project.dir, 'moga.json')), before);
  assert.deepEqual(await marketSource(name, 'component:keyword-captions', 'dark'), first);
});
