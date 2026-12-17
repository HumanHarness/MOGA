// What the graph view draws (studio/features/graph-model.ts, docs/decisions/nodes.md TB10) and the shared pick read
// against a file that changed (studio/features/tsx-pick.ts), over every fixture of engine/fixture/source: every wire
// ends on two boxes of its layer, every reference written is a wire, Draw's list is a port row per node in stacking
// order, boxes the file gives no place get one that overlaps no other box of their column and never move a placed
// box, each type's port takes what the catalogue says, and the composition's graph is a box per layer with a wire per
// reference across layers. A pick of something deleted reads as what held it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { dependencies } from '../core/tsx-dependencies.ts';
import { downstream, traceChain } from '../studio/features/trace-path.ts';
import { refsOf } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import {
  boxHeight,
  BOX_W,
  COMP_H,
  COMP_W,
  compExtras,
  compGraph,
  compositionBlend,
  compLayers,
  layoutTargets,
  layerGraph,
  outType,
  portAt,
  ROW_H,
} from '../studio/features/graph-model.ts';
import { shownPick } from '../studio/features/tsx-pick.ts';

const DIR = path.join(import.meta.dirname, '../engine/fixture/source');
const fixtures = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => ({ name: f, tree: parseTsx(fs.readFileSync(path.join(DIR, f), 'utf8')) }));
const layersIn = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Layer' ? [e, ...layersIn(e.children)] : layersIn(e.children)));

test('every fixture: each wire ends on two boxes of its layer, and each reference written is one', () => {
  let wires = 0;
  for (const f of fixtures)
    for (const l of layersIn(f.tree.root)) {
      const g = layerGraph(l, null);
      const ids = new Set(g.boxes.map((b) => b.id));
      assert.equal(g.boxes.length, l.children.length, `${f.name} ${l.id}: a box per child`);
      for (const w of g.wires) {
        assert.ok(ids.has(w.from) && ids.has(w.to), `${f.name} ${l.id}: ${w.from} → ${w.to}`);
        wires++;
      }
      for (const c of l.children)
        for (const port of ['in', 'of', 'map'])
          for (const r of refsOf(c.attrs[port]) ?? [])
            if (ids.has(r))
              assert.ok(
                g.wires.some((w) => w.from === r && w.to === c.id && w.port === port && !w.through),
                `${f.name}: ${r} → ${c.id}.${port}`,
              );
    }
  assert.ok(wires > 20, `wires: ${wires}`);
});

test("Draw's list is one port with a count, its wires ending down the port in stacking order", () => {
  const layers = layersIn(fixtures.find((f) => f.name === 'layers.tsx')!.tree.root);
  const g = layerGraph(
    layers.find((l) => l.id === 'badge')!,
    null,
  );
  const draw = g.boxes.find((b) => b.tag === 'Draw')!;
  assert.deepEqual(draw.ports[0]!.refs, ['donut', 'bar', 'spark']);
  const ys = ['donut', 'bar', 'spark'].map((r) => portAt(draw, 'in', r).y);
  assert.ok(ys[0]! < ys[1]! && ys[1]! < ys[2]!, `ends ${ys}`);
  assert.ok(ys[2]! - ys[0]! < ROW_H, `one row: ${ys}`);
  assert.equal(g.boxes.find((b) => b.id === 'ring')!.out, 'Path');
});

test('types: a shape without paint is a Path, with paint a Vector, Draw and effects Pixels, particles Points', () => {
  const el = (tag: string, attrs: Record<string, string> = {}): TsxEl => ({ id: 'x', tag, attrs, children: [] });
  assert.equal(outType(el('Ellipse')), 'Path');
  assert.equal(outType(el('Ellipse', { fill: '"#fff"' })), 'Vector');
  assert.equal(outType(el('Union', { in: '{[ref("a")]}' })), 'Path');
  assert.equal(outType(el('Repeat', { in: '{ref("a")}' })), 'Vector');
  assert.equal(outType(el('Draw')), 'Pixel');
  assert.equal(outType(el('Blur', { in: '{ref("d")}' })), 'Pixel');
  assert.equal(outType(el('Emitter')), 'Points');
  assert.equal(outType(el('Output')), null);
});

test('boxes with no place get one that overlaps no other, and a placed box keeps its place', () => {
  const overlap = (a: { x: number; y: number; h: number }, b: { x: number; y: number; h: number }) =>
    a.x < b.x + BOX_W && b.x < a.x + BOX_W && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const f of fixtures)
    for (const l of layersIn(f.tree.root)) {
      const first = l.children[0];
      const places = first ? { nodes: { [first.id]: { x: 900, y: 700 } }, frames: [] } : null;
      for (const p of [null, places]) {
        const g = layerGraph(l, p);
        const boxes = g.boxes.map((b) => ({ id: b.id, x: b.x, y: b.y, h: boxHeight(b) }));
        for (const b of boxes) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y), `${f.name} ${b.id} placed`);
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i]!, boxes[j]!), `${f.name} ${l.id}: ${boxes[i]!.id} over ${boxes[j]!.id}`);
        if (p && first) assert.deepEqual({ x: boxes[0]!.x, y: boxes[0]!.y }, { x: 900, y: 700 });
      }
    }
});

test("the composition's graph: a box per layer, top first, and each reference across layers", () => {
  const tree = parseTsx(`export default (
  <Composition id="c" width={640} height={360} fps={30} duration={2}>
    <Null id="ctl" x={0} />
    <Group id="g">
      <Layer id="card" x={(t) => prop("ctl", "x")}><Draw id="d" in={[]} /><Output id="o" in={ref("d")} /></Layer>
    </Group>
    <Text id="title" text="hi" matte={ref("card")} />
  </Composition>
);
`);
  assert.deepEqual(
    compLayers(tree).map((l) => l.id),
    ['ctl', 'card', 'title'],
  );
  const g = compGraph(tree);
  assert.deepEqual(
    g.boxes.map((b) => b.id),
    ['title', 'card', 'ctl'],
  );
  assert.deepEqual(g.wires.map((w) => `${w.from}>${w.to}:${w.attr}`).sort(), ['card>title:matte', 'ctl>card:x']);
  // a layer read by another stands a row above it
  const y = (id: string) => g.boxes.find((b) => b.id === id)!.y;
  assert.ok(y('ctl') < y('card') && y('card') < y('title'));
});

test('a pick of what was deleted reads as what held it', () => {
  const tree = fixtures.find((f) => f.name === 'layers.tsx')!.tree;
  assert.deepEqual(shownPick({ kind: 'node', layer: 'badge', node: 'bar' }, tree), { kind: 'node', layer: 'badge', node: 'bar' });
  assert.deepEqual(shownPick({ kind: 'node', layer: 'badge', node: 'gone' }, tree), { kind: 'layer', layer: 'badge' });
  assert.deepEqual(shownPick({ kind: 'layer', layer: 'gone' }, tree), { kind: 'none' });
  const wire = { kind: 'wire', layer: 'badge', from: 'ring', to: 'donut', port: 'in' } as const;
  assert.deepEqual(shownPick(wire, tree), wire);
  assert.deepEqual(shownPick({ ...wire, from: 'bar' }, tree), { kind: 'layer', layer: 'badge' });
  assert.deepEqual(shownPick({ kind: 'node', layer: 'badge', node: 'bar' }, null), { kind: 'none' });
});

test("the composition's notes sit under the layer they are about, its sections round the layers they hold", () => {
  const src = fs
    .readFileSync(path.join(import.meta.dirname, '../engine/fixture/source/layers.tsx'), 'utf8')
    .replace(
      /(<Composition[^>]*>)/,
      '$1\n    <Note id="n1" about={[ref("title")]} text="a" />\n    <Section id="s1" of={[ref("title"), ref("badge")]} title="g" />\n    <Section id="s2" of={[]} title="empty" />',
    );
  const tree = parseTsx(src);
  const g = compGraph(tree);
  const { notes, frames } = compExtras(tree, g.boxes);
  const at = (id: string) => g.boxes.find((b) => b.id === id)!;
  // room above the layers for a section's title
  assert.ok(Math.min(...g.boxes.map((b) => b.y)) >= 64);
  const n1 = notes.find((n) => n.id === 'n1')!;
  assert.equal(n1.x, at('title').x);
  assert.ok(n1.y >= Math.max(...g.boxes.map((b) => b.y + COMP_H)));
  const s1 = frames.find((f) => f.id === 's1')!;
  for (const id of ['title', 'badge']) {
    const b = at(id);
    assert.ok(b.x > s1.x && b.x + COMP_W < s1.x + s1.w && b.y > s1.y && b.y + COMP_H < s1.y + s1.h, id);
  }
  assert.ok(!(at('dots').x > s1.x && at('dots').x + COMP_W < s1.x + s1.w), 'dots is not in it');
  const s2 = frames.find((f) => f.id === 's2')!;
  assert.ok(s2.y > n1.y, 'a section holding nothing sits under the notes');
});

test('a layout child feeds its owning box across layers, while local and ambiguous ids stay unwired', () => {
  const tree = parseTsx(`export default (
    <Composition id="layout" width={1080} height={540}>
      <Row id="line">
        <Column id="inside"><Rect id="slot" w={40} h={30}/><Rect id="other" w={20} h={20}/></Column>
        <Rect id="local" x={t=>size('slot').x} w={60} h={60}/>
        <Rect id="repeated" w={10} h={10}/>
      </Row>
      <Row id="second"><Rect id="repeated" w={10} h={10}/></Row>
      <Ellipse id="marker" x={t=>size('slot').x + size('other').w} y={t=>size('repeated').y + size('missing').y}/>
      <Avatar id="person" target={ref('slot')} />
    </Composition>
  );`);
  assert.deepEqual(compGraph(tree).wires, [
    { from: 'line', to: 'marker', attr: 'x', targets: ['slot', 'other'] },
    { from: 'line', to: 'person', attr: 'target', targets: ['slot'] },
  ]);
});

test('layout target choices omit ambiguous children, local nodes, self and downstream readers', () => {
  const tree = parseTsx(`import Avatar from './avatar.tsx';
  export default (<Composition id="c">
    <Row id="line"><Rect id="seat"/><Rect id="repeat"/></Row>
    <Row id="row"><Rect id="repeat"/></Row>
    <Layer id="art"><Rect id="ink"/></Layer>
    <Avatar id="kiko" slotOf={ref('seat')}/>
    <Avatar id="follows" slotOf={ref('kiko')}/>
  </Composition>);`);
  assert.deepEqual(
    layoutTargets(tree, 'kiko', 'slotOf').map((c) => c.title),
    ['line', 'line / seat', 'row', 'art'],
  );
  assert.deepEqual(layoutTargets(tree, 'kiko', 'parent'), []);
});

test('trace follows property paths in either file order and keeps every reader in a branch', () => {
  const { edges } = dependencies(
    parseTsx(`export default (
 <Composition id="c" width={640} height={360} fps={30} duration={2}>
  <Null id="wind" value={0}/>
  <Null id="face" yaw={(t)=>prop("wind","value")} pitch={(t)=>prop("wind","value")}/>
  <Null id="twin" yaw={(t)=>prop("face","yaw")} />
  <Null id="other" value={1}/>
  <Null id="extra" yaw={(t)=>prop("other","value")}/>
 </Composition>);`),
  );
  const path = downstream(edges, 'c/wind/value');
  assert.deepEqual(
    path.map((e) => [e.to.layer, e.to.attr]),
    [
      ['face', 'yaw'],
      ['face', 'pitch'],
      ['twin', 'yaw'],
    ],
  );
  assert.equal(traceChain(path), null);
  const [first, branch, last] = path;
  assert.deepEqual(traceChain([last!, first!]), [first, last]);
  assert.equal(traceChain([branch!, last!]), null);
  assert.equal(traceChain([first!, { ...last!, to: first!.to }]), null);
  assert.equal(traceChain([{ ...first!, kind: 'layout' }]), null);
  const cycle = [first!, last!, { ...last!, from: last!.to, to: first!.from }];
  assert.equal(traceChain(cycle), null);
  assert.deepEqual(downstream(cycle, 'c/wind/value'), cycle);
  assert.deepEqual(downstream(edges, 'c/absent/value'), []);
  assert.equal(traceChain([]), null);
});

test('the graph shows the composition blend separately from the layer mode', () => {
  const tree = parseTsx('import Card from "./card.tsx";\nexport default (<Composition id="main"><Card id="a" blend="screen" /></Composition>);');
  const root = tree.root[0]!;
  assert.equal(compositionBlend(root), 'linear');
  root.attrs.blend = '"srgb"';
  const card = parseTsx('export default (<Composition id="card" />);').root[0]!;
  tree.definitions = { Card: { root: card, file: 'card.tsx', inputs: {}, revision: '', source: '', lines: [], lets: [], callers: ['a'] } };
  assert.equal(compGraph(tree).boxes[0]?.blend, 'srgb');
  card.attrs.blend = '"linear"';
  assert.equal(compGraph(tree).boxes[0]?.blend, 'linear');
  assert.equal(compositionBlend(tree.root[0]?.children[0]), undefined);
});
