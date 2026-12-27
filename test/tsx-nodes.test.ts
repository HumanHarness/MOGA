// A composition in TSX read and written by its layers' nodes (ops/tsx-nodes.ts, docs/decisions/nodes.md TB7): the list of
// TSX compositions, a read as the tree, one edit a write printed back to the file, and a refused edit or a path outside
// compositions/ leaving the file as it was; the graph view's places (graph.json) read with it, written by place_nodes
// alone, and kept to the nodes that exist by every write (N7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { effectLayerAt, rowsNamed } from '../studio/features/tsx-pick.ts';
import { EFFECT_PRESETS, presetFits } from '../core/effect-presets.ts';
import { tsxBoxesAt } from '../ops/tsx-compile.ts';
import { tsxParams } from '../studio/features/tsx-keys.ts';
import { graphPath, placeTsxNodes, readTsx, writeTsxNodes } from '../ops/tsx-nodes.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxCompositions, tsxFiles } from '../ops/tsx-files.ts';

const REPO = path.resolve(import.meta.dirname, '..');

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tsx-nodes-'));
  fs.mkdirSync(path.join(dir, 'compositions/shots'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/layers.tsx'));
  fs.writeFileSync(path.join(dir, 'compositions/shots/old.json'), '{}');
  return dir;
}

test('the TSX compositions are listed by their path, and only those', () => {
  const dir = project();
  fs.copyFileSync(path.join(dir, 'compositions/layers.tsx'), path.join(dir, 'compositions/shots/two.tsx'));
  assert.deepEqual(tsxCompositions(dir), ['compositions/layers.tsx', 'compositions/shots/two.tsx']);
  // a file in the folder named after a composition is a part of it (core/tsx-folders.ts)
  fs.mkdirSync(path.join(dir, 'compositions/layers'));
  fs.writeFileSync(path.join(dir, 'compositions/layers/intro.tsx'), 'export default () => <Group id="root" />;\n');
  assert.deepEqual(tsxCompositions(dir), ['compositions/layers.tsx', 'compositions/shots/two.tsx']);
  assert.deepEqual(tsxFiles(dir), ['compositions/layers.tsx', 'compositions/layers/intro.tsx', 'compositions/shots/two.tsx']);
  assert.deepEqual(tsxCompositions(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-empty-'))), []);
});

test('a value written is printed to the file, and read back the same', () => {
  const dir = project();
  const w = writeTsxNodes(dir, 'compositions/layers.tsx', 'badge', { edit: 'value', node: 'bar', attr: 'radius', value: '{12}' });
  const file = fs.readFileSync(path.join(dir, 'compositions/layers.tsx'), 'utf8');
  assert.equal(file, w.text);
  assert.match(file, /<Rect id="bar"[^>]*radius=\{12\}/);
  const r = readTsx(dir, 'compositions/layers.tsx');
  assert.deepEqual(r.tree, w.tree);
});

test('a refused edit, a missing layer and a path outside compositions leave the file as it was', () => {
  const dir = project();
  const file = path.join(dir, 'compositions/layers.tsx');
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => writeTsxNodes(dir, 'compositions/layers.tsx', 'badge', { edit: 'value', node: 'donut', attr: 'in', value: '{[]}' }), /wire/);
  assert.throws(() => writeTsxNodes(dir, 'compositions/layers.tsx', 'nope', { edit: 'delete', nodes: ['bar'] }), /no <Layer>/);
  assert.throws(() => readTsx(dir, '../etc/passwd.tsx'), /not a composition/);
  assert.throws(() => readTsx(dir, 'compositions/missing.tsx'), /there is no/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a note in a layer and a marker in the composition are written to the file and read back the same', () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  writeTsxNodes(dir, rel, 'badge', {
    edit: 'add',
    node: { id: 'why', tag: 'Note', attrs: { text: '"the bar sits in the ring"', about: '{[ref("bar"), ref("ring")]}' } },
  });
  const w = writeTsxNodes(dir, rel, null, { edit: 'add', node: { id: 'drop', tag: 'Marker', attrs: { at: '{1.5}', text: '"the beat"' } } });
  const file = fs.readFileSync(path.join(dir, rel), 'utf8');
  assert.match(file, /<Note id="why" about=\{\[ref\("bar"\), ref\("ring"\)\]\} text="the bar sits in the ring" \/>/);
  assert.match(file, /<Marker id="drop" at=\{1\.5\} text="the beat" \/>\n  <\/Composition>/);
  assert.equal(w.text, file);
  // the bar renamed: the note follows it
  writeTsxNodes(dir, rel, 'badge', { edit: 'rename', node: 'bar', to: 'beam' });
  assert.match(fs.readFileSync(path.join(dir, rel), 'utf8'), /about=\{\[ref\("beam"\), ref\("ring"\)\]\}/);
  assert.throws(() => writeTsxNodes(dir, rel, null, { edit: 'delete', nodes: ['badge'] }), /no note, section or marker/);
  writeTsxNodes(dir, rel, null, { edit: 'delete', nodes: ['drop'] });
  assert.doesNotMatch(fs.readFileSync(path.join(dir, rel), 'utf8'), /Marker/);
});

test("the graph view's places: none until placed, written to graph.json alone, kept to the nodes that exist", () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  const tsx = path.join(dir, rel);
  const graph = path.join(dir, graphPath(rel));
  assert.equal(graphPath(rel), 'compositions/layers.graph.json');
  assert.equal(readTsx(dir, rel).places, null);
  // a write with no graph.json makes none
  writeTsxNodes(dir, rel, 'badge', { edit: 'value', node: 'bar', attr: 'radius', value: '{12}' });
  assert.equal(fs.existsSync(graph), false);

  const before = fs.readFileSync(tsx, 'utf8');
  const p = placeTsxNodes(dir, rel, 'badge', { at: { bar: { x: 10.4, y: 20.6 }, nowhere: { x: 1, y: 1 } } });
  assert.deepEqual(p.places.layers.badge!.nodes, { bar: { x: 10, y: 21 } });
  assert.equal(fs.readFileSync(tsx, 'utf8'), before, 'the composition is not written');
  assert.deepEqual(readTsx(dir, rel).places, p.places);

  // a frame drawn, then moved with the box in it
  placeTsxNodes(dir, rel, 'badge', { frame: { add: { id: 'f', x: 0, y: 0, w: 200, h: 200, title: 'Bar' } } });
  const moved = placeTsxNodes(dir, rel, 'badge', { frame: { move: 'f', dx: 100, dy: 0 } });
  assert.deepEqual(moved.places.layers.badge!.nodes.bar, { x: 110, y: 21 });
  assert.equal(moved.places.layers.badge!.frames[0]!.x, 100);

  // a rename keeps the place under the new id; a delete drops it; every node then has a place
  const r = writeTsxNodes(dir, rel, 'badge', { edit: 'rename', node: 'bar', to: 'beam' });
  assert.deepEqual(r.places!.layers.badge!.nodes.beam, { x: 110, y: 21 });
  assert.equal(r.places!.layers.badge!.nodes.bar, undefined);
  const ids = (l: string) =>
    readTsx(dir, rel)
      .tree.root[0]!.children.find((c) => c.id === l)!
      .children.map((c) => c.id)
      .sort();
  assert.deepEqual(Object.keys(r.places!.layers.badge!.nodes).sort(), ids('badge'));
  assert.deepEqual(JSON.parse(fs.readFileSync(graph, 'utf8')), r.places);
});

test('place_nodes refuses with why: a missing layer, nothing to do, a graph.json that cannot be read', () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  assert.throws(() => placeTsxNodes(dir, rel, 'nope', { at: { bar: { x: 0, y: 0 } } }), /no <Layer>, <Video> or <Image> "nope"/);
  assert.throws(() => placeTsxNodes(dir, rel, 'badge', {}), /needs at/);
  fs.writeFileSync(path.join(dir, graphPath(rel)), '{ not json');
  const r = readTsx(dir, rel);
  assert.equal(r.places, null);
  assert.match(r.placesWhy ?? '', /layers\.graph\.json could not be read/);
  assert.throws(() => placeTsxNodes(dir, rel, 'badge', { at: { bar: { x: 0, y: 0 } } }), /could not be read/);
  // a node edit still writes the file, and leaves the broken graph.json for a person to see
  const w = writeTsxNodes(dir, rel, 'badge', { edit: 'value', node: 'bar', attr: 'radius', value: '{12}' });
  assert.match(w.placesWhy ?? '', /could not be read/);
  assert.equal(fs.readFileSync(path.join(dir, graphPath(rel)), 'utf8'), '{ not json');
});

test("the composition's own graph: its notes and layers placed under graph.json's composition, kept to what it holds", () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  writeTsxNodes(dir, rel, null, { edit: 'add', node: { id: 'plan', tag: 'Note', attrs: { text: '"the order"', about: '{[ref("badge")]}' } } });
  const before = fs.readFileSync(path.join(dir, rel), 'utf8');
  const p = placeTsxNodes(dir, rel, null, { at: { plan: { x: 5.2, y: 6.7 }, badge: { x: 300, y: 40 }, ring: { x: 1, y: 1 } } });
  // the composition's own children only: a layer's node is not one of them
  assert.deepEqual(p.places.composition, { nodes: { plan: { x: 5, y: 7 }, badge: { x: 300, y: 40 } }, frames: [] });
  assert.deepEqual(p.places.layers, {});
  assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), before, 'the composition is not written');
  placeTsxNodes(dir, rel, null, { frame: { add: { id: 'g', x: 0, y: 0, w: 400, h: 200, title: 'Opening' } } });
  // a layer's write keeps the composition's places
  const v = writeTsxNodes(dir, rel, 'badge', { edit: 'value', node: 'bar', attr: 'radius', value: '{12}' });
  assert.deepEqual(v.places!.composition!.nodes.plan, { x: 5, y: 7 });
  assert.equal(v.places!.composition!.frames[0]!.title, 'Opening');
  // the note renamed keeps its place; deleted, it is dropped
  const r = writeTsxNodes(dir, rel, null, { edit: 'rename', node: 'plan', to: 'order' });
  assert.deepEqual(r.places!.composition!.nodes, { order: { x: 5, y: 7 }, badge: { x: 300, y: 40 } });
  const d = writeTsxNodes(dir, rel, null, { edit: 'delete', nodes: ['order'] });
  assert.deepEqual(d.places!.composition!.nodes, { badge: { x: 300, y: 40 } });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, graphPath(rel)), 'utf8')), d.places);
});

test('a drop on the text node addresses the enclosing layer and keeps the local clock', () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  fs.writeFileSync(
    path.join(dir, rel),
    `export default (<Composition id="film" width={640} height={360} fps={30} duration={5}>
    <Group id="head"><Text id="title" start={1} duration={3} text="Hello" /></Group>
  </Composition>);`,
  );
  const add = (layer: string, id: string) =>
    writeTsxNodes(dir, rel, layer, {
      edit: 'add',
      node: { id, tag: 'Blur', attrs: { radius: '{[{at:0,value:1},{at:1,value:10}]}' } },
    });
  const targetAt = (tree: ReturnType<typeof readTsx>['tree'], ids: string[]) => effectLayerAt(tree, ids, (el) => presetFits(el, EFFECT_PRESETS[0]!).ok);
  assert.equal(targetAt(readTsx(dir, rel).tree, ['title', 'head']), 'title');
  const first = add('title', 'blur1');
  const target = targetAt(first.tree, ['title-text', 'title', 'head']);
  assert.equal(target, 'title');
  assert.throws(() => add('title-text', 'wrong'), /no <Layer>/);
  const next = add(target, 'blur2');
  const params = tsxParams(rel, next.tree, true).params;
  assert.deepEqual(
    params.find((p) => p.name === 'title/blur2/radius')?.stops?.map((s) => s.t),
    [1, 2],
  );
  assert.equal(params.find((p) => p.name === 'title/title-text/text')?.value, 'Hello');
});

test('the text and an existing element with the proposed node id both keep their frame boxes', async () => {
  const dir = project();
  const rel = 'compositions/layers.tsx';
  fs.writeFileSync(
    path.join(dir, rel),
    `export default (<Composition id="film" width={640} height={360} fps={30} duration={3}>
    <Text id="title" text="Sunrise" size={74} x={330} y={180} />
    <Rect id="title-text" w={30} h={30} x={100} y={30} fill="#ffaa33" />
    <Layer id="badge"><Rect id="title-draw" w={20} h={20} fill="#fff" />
      <Draw id="draw" in={[ref("title-draw")]} /><Output id="title-out" in={ref("draw")} />
    </Layer>
  </Composition>);`,
  );
  const { tree } = writeTsxNodes(dir, rel, 'title', { edit: 'add', node: { id: 'fx', tag: 'Blur', attrs: { radius: '{5}' } } });
  const layer = tree.root[0]!.children[0]!;
  assert.deepEqual(
    layer.children.map((n) => n.id),
    ['title-text-2', 'title-draw-2', 'fx', 'title-out-2'],
  );
  const boxes = await tsxBoxesAt(dir, rel, [0]);
  assert.ok('frames' in boxes);
  const ids = boxes.frames[0]!.map((b) => b.id);
  for (const id of ['title', 'title-text', 'title-text-2']) assert.ok(ids.includes(id), JSON.stringify(ids));
});

test('a group picked on the frame lights its own row, and what is in one the row of its layer', () => {
  const tree = parseTsx(`export default (
  <Composition id="film" duration={2} fps={30} height={1080} width={1920}>
    <Group id="shot">
      <Group id="fit">
        <Rect id="box" h={10} w={10} />
      </Group>
    </Group>
    <Rect id="ground" h={10} w={10} />
  </Composition>
);
`);
  assert.deepEqual(rowsNamed(tree, ['shot']), ['shot']);
  assert.deepEqual(rowsNamed(tree, ['ground', 'shot', 'ground']), ['ground', 'shot']);
  assert.deepEqual(rowsNamed(tree, ['box']), ['box']);
  assert.deepEqual(rowsNamed(tree, ['gone']), []);
});
