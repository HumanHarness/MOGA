import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tsxBoxesAt, type TsxBox } from '../ops/tsx-compile.ts';
import { marketSource } from '../ops/market-source.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-layer-'));
const { server, url } = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' } as Env);
process.env.MOGA_HUB_URL = url;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());
const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const pick = { composition: 'shot', element: 'badge' };
const spec = { ...pick, name: '@demo/badge', version: '1.0.0', preview: false };
const graph = `<Layer id="badge" x={960} y={540} start={1} duration={4}>
<Ellipse id="circle" w={[{at:0,value:70},{at:3,value:198}]} h={100} fill="#ff8800"/>
<Draw id="draw" in={ref("circle")} /><Output id="out" in={ref("draw")}/></Layer>`;
function project(body: string, imports = '') {
  const dir = tmpProject();
  fs.writeFileSync(
    path.join(dir, 'compositions/shot.tsx'),
    imports + `export default (<Composition id="shot" width={1920} height={1080} fps={24} duration={7}>${body}</Composition>);`,
  );
  return createContext(dir);
}
test('pack, publish, try in isolation, import and open a timed graph', async () => {
  const ctx = project(graph + '<Rect id="private" w={20} h={20}/>');
  const pkg = await run(ctx, 'pack_layer', spec);
  assert.deepEqual([pkg.start, pkg.duration, pkg.fps], [1, 4, 24]);
  // the component, and the layer it places in a file of its own
  assert.deepEqual([...pkg.files].sort(), ['badge.tsx', 'badge/placement.tsx']);
  const published = await run(ctx, 'hub_publish', spec);
  assert.equal(published.hash, pkg.hash);
  const user = createContext(tmpProject());
  const found = await run(user, 'hub_search', { kind: 'all', query: 'badge' });
  assert.ok(found.packages.some((p: { name: string }) => p.name === spec.name));
  const { source } = await marketSource(spec.name, 'component:badge', 'dark');
  assert.ok(!('skipped' in source));
  assert.match(source.files[source.entry]!, /duration=\{4\} fps=\{24\} theme="dark"/);
  const rel = 'packages/@demo/badge/badge.tsx';
  const file = path.join(user.project.dir, rel);
  assert.ok(!fs.existsSync(file));
  await run(user, 'hub_import', { name: spec.name });
  const top = fs.readFileSync(file, 'utf8');
  assert.ok(Object.values(source.files).includes(top));
  const text = fs.readFileSync(file.replace('badge.tsx', 'badge/placement.tsx'), 'utf8');
  assert.doesNotMatch(text, /private/);
  assert.match(text, /ref\("circle"\)/);
  assert.match(text, /198/);
  const opened = await run(user, 'open_pack', { data: fs.readFileSync(pkg.file).toString('base64') });
  assert.equal(fs.readFileSync(path.join(opened.dir, rel), 'utf8'), top);
  assert.match(fs.readFileSync(path.join(opened.dir, 'compositions/badge.tsx'), 'utf8'), /duration=\{4\} fps=\{24\}/);
});
test('a layer timed in frames is packed in seconds, as a film of any rate may place it', async () => {
  const frames = graph.replace('start={1} duration={4}', 'start="24f" duration="96f"').replace('at:3,', 'at:"72f",');
  const [a, b] = [await run(project(graph), 'pack_layer', spec), await run(project(frames), 'pack_layer', spec)];
  assert.deepEqual([b.start, b.duration, b.hash], [a.start, a.duration, a.hash]);
});
test('a linked layer brings only the reviewed dependencies, including component files', async () => {
  const ctx = project(
    `<Group id="cards"><Null id="rig" start={1} x={4}/><Card id="badge" parent="rig" start={1} duration={2}/></Group>`,
    'import Card from "../components/card.tsx";\n',
  );
  const f = path.join(ctx.project.dir, 'components/card.tsx');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, 'export default function Card(){return <Rect id="card" w={70} h={80} fill="#ffee00" />;}');
  const plan = await run(ctx, 'layer_dependencies', pick);
  assert.deepEqual(plan.layers, ['rig', 'badge']);
  assert.deepEqual(plan.dependencies, ['components/card.tsx']);
  await assert.rejects(run(ctx, 'pack_layer', spec), /layer_dependencies/);
  const args = { ...spec, expected: plan.revision };
  const pkg = await run(ctx, 'pack_layer', args);
  assert.deepEqual(
    pkg.files.filter((f: string) => !f.startsWith('badge')),
    ['deps/components/card.tsx'],
  );
  await run(ctx, 'open_pack', { data: fs.readFileSync(pkg.file).toString('base64') });
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('70', '71'));
  await assert.rejects(run(ctx, 'hub_publish', args), /changed/);
});
test('broken links or missing files cannot become partial packages', async () => {
  await assert.rejects(run(project('<Rect id="badge" parent="missing" />'), 'pack_layer', spec), /missing/);
  await assert.rejects(run(project('<Card id="badge"/>', 'import Card from "../components/missing.tsx";\n'), 'pack_layer', spec), /missing/);
});
test('a track clip starts at zero and keeps its original placement and graph layout', async () => {
  const ctx = project('<Track id="video" label="blue" sync={true}>' + graph + '</Track>');
  const f = path.join(ctx.project.dir, 'compositions/shot.tsx');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('<Composition ', '<Composition timeline="tracks" '));
  const layout = { nodes: { circle: { x: 320, y: 50 } }, frames: [] };
  fs.writeFileSync(f.replace('.tsx', '.graph.json'), JSON.stringify({ layers: { badge: layout, private: { nodes: {}, frames: [] } } }));
  const pkg = await run(ctx, 'pack_layer', spec);
  const opened = await run(ctx, 'open_pack', { data: fs.readFileSync(pkg.file).toString('base64') });
  const base = path.join(opened.dir, 'packages/@demo/badge');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, 'badge/placement.graph.json'), 'utf8')), { layers: { badge: layout } });
  assert.match(fs.readFileSync(path.join(base, 'badge.tsx'), 'utf8'), /"start":1/);
  const times = Array.from({ length: 96 }, (_, i) => i / 24);
  const original = await tsxBoxesAt(
    ctx.project.dir,
    'compositions/shot.tsx',
    times.map((t) => t + 1),
  );
  const restored = await tsxBoxesAt(opened.dir, 'compositions/badge.tsx', times);
  assert.ok('frames' in original && 'frames' in restored);
  for (const [index, frame] of original.frames.entries()) {
    const a = frame.find((n) => n.id === 'circle')!;
    const b: TsxBox = restored.frames[index]!.find((n) => n.id.endsWith('/circle'))!;
    assert.equal(b.visible, a.visible);
    for (const [i, v] of a.quad.flat().entries()) assert.ok(Math.abs(v - b.quad.flat()[i]!) < 1e-7);
  }
});
test('the mask and linked control survive, with two independent clocks in another project', async () => {
  const ctx = project(
    '<Null id="rig" value={[{at:0,value:30},{at:1,value:100}]}/><Rect id="badge" w={t=>prop("rig","value")} h={50} />',
    'export const meta = {"controls":[{"id":"size","element":"rig","attr":"value"},{"id":"private","element":"other"}]};\n',
  );
  const plan = await run(ctx, 'layer_dependencies', pick);
  assert.deepEqual(plan.layers, ['rig', 'badge']);
  const pkg = await run(ctx, 'pack_layer', { ...spec, expected: plan.revision });
  const user = project('<Card id="first"/><Card id="second" start={0.5}/>', 'import Card from "@demo/badge/badge.tsx";\n');
  await run(user, 'import_package', { data: fs.readFileSync(pkg.file).toString('base64') });
  const text = fs.readFileSync(path.join(user.project.dir, 'packages/@demo/badge/badge.tsx'), 'utf8');
  assert.match(text, /"size"/);
  assert.doesNotMatch(text, /private/);
  const at = await tsxBoxesAt(user.project.dir, 'compositions/shot.tsx', [0.5]);
  assert.ok('frames' in at);
  assert.deepEqual(
    at.frames[0]!.filter((n) => n.id.endsWith('/badge')).map((n) => n.w),
    [65, 30],
  );
  const masked = project(
    '<Group id="g"><Rect id="cut" off={true} w={50} h={50}/><Rect id="badge" matte={ref("cut")} w={80} h={80}/><Rect id="other" w={30} h={30}/></Group>',
  );
  const mask = await run(masked, 'layer_dependencies', pick);
  assert.deepEqual(mask.layers, ['cut', 'badge']);
  await run(masked, 'pack_layer', { ...spec, expected: mask.revision });
});
test('a local image follows the package name and stale or linked media is refused', async () => {
  const ctx = project('<Image id="badge" src="media/pic.png" w={50} h={50}/>');
  const asset = path.join(ctx.project.dir, 'media/pic.png');
  fs.mkdirSync(path.dirname(asset), { recursive: true });
  fs.writeFileSync(asset, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
  const plan = await run(ctx, 'layer_dependencies', pick);
  assert.deepEqual(plan.dependencies, ['media/pic.png']);
  const args = { ...spec, name: '@demo/picture', expected: plan.revision };
  const pkg = await run(ctx, 'pack_layer', args);
  const opened = await run(ctx, 'open_pack', { data: fs.readFileSync(pkg.file).toString('base64') });
  const rel = 'packages/@demo/picture/deps/media/pic.png';
  assert.deepEqual(fs.readFileSync(path.join(opened.dir, rel)), fs.readFileSync(asset));
  assert.ok(fs.readFileSync(path.join(opened.dir, 'packages/@demo/picture/badge/placement.tsx'), 'utf8').includes(rel));
  fs.appendFileSync(asset, 'changed');
  await assert.rejects(run(ctx, 'pack_layer', args), /changed/);
  if (process.platform !== 'win32') {
    fs.renameSync(asset, asset + '.original');
    fs.symlinkSync(asset + '.original', asset);
    await assert.rejects(run(ctx, 'pack_layer', args), /linked/);
  }
});
test('Hub can retrieve identical placements under two package names and versions', async () => {
  const ctx = project(graph);
  const light = { ...spec, name: '@demo/card-light' };
  const dark = { ...spec, name: '@demo/card-dark' };
  const a = await run(ctx, 'hub_publish', light);
  const b = await run(ctx, 'hub_publish', dark);
  const patch = await run(ctx, 'pack_layer', { ...light, version: '1.0.1' });
  const user = createContext(tmpProject());
  for (const sent of [a, b]) {
    const { source } = await marketSource(sent.name, 'component:badge', 'light');
    assert.ok(!('skipped' in source));
    const imported = await run(user, 'hub_import', { name: sent.name });
    assert.equal(imported.hash, sent.hash);
    assert.ok(fs.existsSync(path.join(user.project.dir, 'packages', sent.name, 'badge.tsx')));
  }
  assert.equal(new Set([a.hash, b.hash, patch.hash]).size, 3);
});
test('a shared layer goes into the open composition at the playhead, for its own length, drawn where it was', async () => {
  const ctx = project(graph);
  const pkg = await run(ctx, 'pack_layer', spec);
  const user = project('<Rect id="bg" w={1920} h={1080} x={960} y={540} duration={7}/>');
  await assert.rejects(run(user, 'add_elements', { composition: 'shot', items: [{ package: spec.name }], start: 2 }), /hub_import/);
  await run(user, 'import_package', { data: fs.readFileSync(pkg.file).toString('base64') });
  const added = await run(user, 'add_elements', { composition: 'shot', items: [{ package: spec.name }], start: 2 });
  assert.deepEqual(added.elements, [{ element: 'badge', start: 2, end: 6 }]);
  const again = await run(user, 'add_elements', { composition: 'shot', items: [{ package: spec.name + '/badge' }], start: 0 });
  assert.equal(again.elements[0].element, 'badge-2');
  const text = fs.readFileSync(path.join(user.project.dir, 'compositions/shot.tsx'), 'utf8');
  assert.equal(text.match(/import Badge from "@demo\/badge\/badge.tsx"/g)?.length, 1);
  const times = [0.5, 1.5, 3.5];
  const original = await tsxBoxesAt(
    ctx.project.dir,
    'compositions/shot.tsx',
    times.map((t) => t + 1),
  );
  const placed = await tsxBoxesAt(
    user.project.dir,
    'compositions/shot.tsx',
    times.map((t) => t + 2),
  );
  assert.ok('frames' in original && 'frames' in placed);
  for (const [k, frame] of original.frames.entries()) {
    const a = frame.find((n) => n.id === 'circle')!;
    const b: TsxBox = placed.frames[k]!.find((n) => n.id.startsWith('badge/') && n.id.endsWith('/circle'))!;
    assert.ok(b, JSON.stringify(placed.frames[k]!.map((n) => n.id)));
    for (const [i, v] of a.quad.flat().entries()) assert.ok(Math.abs(v - b.quad.flat()[i]!) < 1e-6, `${times[k]}: ${a.quad} vs ${b.quad}`);
  }
});
test('a layer with its video travels to the Hub in pieces and comes back whole', async () => {
  const ctx = project('<Video id="badge" src="media/clip.mp4" x={960} y={540} w={640} h={360} duration={2}/>');
  const clip = path.join(ctx.project.dir, 'media/clip.mp4');
  fs.mkdirSync(path.dirname(clip), { recursive: true });
  fs.writeFileSync(clip, crypto.randomBytes(3 * 1024 * 1024));
  const plan = await run(ctx, 'layer_dependencies', pick);
  assert.deepEqual(plan.dependencies, ['media/clip.mp4']);
  const args = { ...spec, name: '@demo/clip', expected: plan.revision };
  const pkg = await run(ctx, 'pack_layer', args);
  assert.ok(pkg.files.includes('media/clip.mp4'));
  await run(ctx, 'hub_publish', args);
  const user = createContext(tmpProject());
  await run(user, 'hub_import', { name: '@demo/clip' });
  const rel = 'packages/@demo/clip/media/clip.mp4';
  assert.deepEqual(fs.readFileSync(path.join(user.project.dir, rel)), fs.readFileSync(clip));
  assert.ok(fs.readFileSync(path.join(user.project.dir, 'packages/@demo/clip/badge/placement.tsx'), 'utf8').includes(rel));
});
test('the Marketplace lists a published layer under 图层 with its length, and only there', async () => {
  const ctx = project(graph);
  const args = { ...spec, name: '@demo/listed', title: 'Orange badge', description: 'A badge that grows' };
  await run(ctx, 'hub_publish', args);
  const user = createContext(tmpProject());
  const { items } = await run(user, 'hub_items', { kind: 'layer', query: 'listed' });
  assert.equal(items.length, 1);
  const [it] = items;
  assert.deepEqual(
    [it.kind, it.name, it.title, it.whole, it.place, it.layer],
    ['layer', 'badge', 'Orange badge', true, '@demo/listed/badge', { duration: 4, fps: 24 }],
  );
  assert.ok(!it.imported);
  const any = await run(user, 'hub_items', { query: 'listed' });
  assert.ok(!any.items.some((i: { package: { name: string } }) => i.package.name === '@demo/listed'), 'a MOGA from before layers never sees one');
  await run(user, 'hub_import', { name: it.import });
  assert.ok((await run(user, 'hub_items', { kind: 'layer', query: 'listed' })).items[0].imported);
});
test("an official pack's layers each say their own length and what they are", async () => {
  const { packSource } = await import('../ops/source-packages.ts');
  const { itemsOf, readAny } = await import('../ops/package-format.ts');
  const { bytes } = packSource(path.join(import.meta.dirname, '../engine/library/callouts'), {
    name: '@moga/callouts',
    version: '2.0.0',
    title: 'Callouts',
    description: '',
  });
  const { manifest, files } = readAny(bytes);
  const note = itemsOf(manifest, files).find((i) => i.name === 'arrow-note')!;
  assert.deepEqual([note.kind, note.layer], ['layer', { duration: 3, fps: 30 }]);
  assert.match(note.description, /^a note and a hand-drawn arrow/);
});
test("a pack's layer shows its own cover on its card", async () => {
  const { setItemCover } = await import('../ops/hub-covers.ts');
  const ctx = project(graph);
  const args = { ...spec, name: '@demo/covered' };
  const sent = await run(ctx, 'hub_publish', args);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await setItemCover(sent.hash, 'layer', 'badge', 'light', png);
  const { items } = await run(createContext(tmpProject()), 'hub_items', { kind: 'layer', query: 'covered' });
  assert.match(items[0].previews.light, new RegExp(`/v1/items/${sent.hash}/layer/badge/light\\.png$`));
});
test('a packed layer takes the keys of a const its file shares with it', async () => {
  const ctx = project(graph.replace('<Layer id="badge"', '<Layer id="badge" opacity={fade}'), 'const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }];\n');
  const pkg = await run(ctx, 'pack_layer', { ...spec, name: '@demo/shared-badge' });
  const opened = await run(createContext(tmpProject()), 'open_pack', { data: fs.readFileSync(pkg.file).toString('base64') });
  const text = fs.readFileSync(path.join(opened.dir, 'packages/@demo/shared-badge/badge/placement.tsx'), 'utf8');
  assert.doesNotMatch(text, /\{fade\}/);
  assert.match(text, /opacity=\{\[\{ ?at: 0, value: 0 ?\}, \{ ?at: 2, value: 1 ?\}\]\}/);
});
