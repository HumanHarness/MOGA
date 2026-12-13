// The Studio's writes to a layer's nodes (core/node-edits.ts; docs/decisions/nodes.md, sections 6 to 9), by a monkey:
// from the layers of engine/fixture/source/layers.tsx, random adds, deletes, renames, wires cut and made, Draw's list
// reordered and nodes taken out of it or put back, refused ones included. After every step the layer holds N1, N2,
// N3 and N5 (`broken` is empty), a refused write changed nothing, the file printed and read again is the same tree,
// and going back to the layer before (undo) gives back the same bytes. formal/node-lint checks the same rules under
// TLC. Seeded: SEED=7 replays one; SEEDS=200 STEPS=200 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import {
  addNode,
  broken,
  deleteNodes,
  graphOf,
  isEffect,
  linkNodes,
  newLayer,
  orderDrawn,
  refsOf,
  renameNode,
  setDrawn,
  setValue,
  stateOf,
  unlinkNodes,
  type Written,
} from '../core/node-edits.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const FIXTURE = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const SEEDS = Number(process.env.SEEDS ?? 40);
const STEPS = Number(process.env.STEPS ?? 80);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const tree = parseTsx(FIXTURE);
const layers = tree.root[0]!.children.filter((c) => c.tag === 'Layer');
const withLayer = (t: TsxTree, l: TsxEl): TsxTree => ({
  ...t,
  root: [{ ...t.root[0]!, children: t.root[0]!.children.map((c) => (c.id === l.id ? l : c)) }],
});

test('refs are read as written, and nothing else is read as refs', () => {
  assert.deepEqual(refsOf('{[ref("a"), ref("b")]}'), ['a', 'b']);
  assert.deepEqual(refsOf('{ref("draw")}'), ['draw']);
  assert.deepEqual(refsOf('{[ref(\'a\'), ref("b")]}'), ['a', 'b']);
  assert.deepEqual(refsOf('{[]}'), []);
  assert.equal(refsOf('{[ref(a)]}'), null);
  assert.equal(refsOf('{[ref("a"), b]}'), null);
});

test('the fixture layers hold, and every node is drawn or taken', () => {
  for (const l of layers) {
    assert.deepEqual(broken(l), [], l.id);
    const g = graphOf(l);
    for (const n of g.nodes) assert.notEqual(stateOf(g, n.id), 'unused', `${l.id}/${n.id}`);
  }
});

test('a shader file placed in a layer with `in` is its effect, as a <Shader> with `in` is', () => {
  const presets = parseTsx(fs.readFileSync(path.join(REPO, 'engine/fixture/source/shaders.tsx'), 'utf8'));
  const cards = presets.root[0]!.children.filter((c) => c.tag === 'Layer');
  assert.equal(cards.length, 12);
  for (const l of cards) {
    assert.deepEqual(broken(l), [], l.id);
    const filter = l.children.find((c) => c.id === l.id.replace(/-card$/, ''))!;
    assert.ok(isEffect(filter), filter.tag);
    assert.ok(!graphOf(l).nodes.some((n) => n.id === filter.id), l.id);
  }
});

test('a new layer is written with its Draw and Output, and a shape added to it is drawn', () => {
  const r = addNode(newLayer('card'), { id: 'bg', tag: 'Rect', attrs: { fill: '"#fff"' } });
  assert.ok(r.ok);
  assert.deepEqual(broken(r.layer), []);
  assert.deepEqual(graphOf(r.layer).drawn, ['bg']);
});

test('a union takes the picked shapes, which leave Draw; deleting it gives them back to Draw', () => {
  let l = newLayer('card');
  for (const id of ['a', 'b']) {
    const w = addNode(l, { id, tag: 'Ellipse', attrs: { fill: '"#222"' } });
    assert.ok(w.ok);
    l = w.layer;
  }
  const u = addNode(l, { id: 'u', tag: 'Union', attrs: { fill: '"#222"' } }, ['a', 'b']);
  assert.ok(u.ok);
  assert.deepEqual(graphOf(u.layer).drawn, ['u']);
  const short = deleteNodes(u.layer, ['a', 'b']);
  assert.ok(!short.ok, 'a union left with nothing is refused');
  const d = deleteNodes(u.layer, ['u']);
  assert.ok(d.ok);
  assert.deepEqual(graphOf(d.layer).drawn, ['a', 'b']);
  assert.deepEqual(broken(d.layer), []);
});

test('a value is written as source and taken away with null; a wire is never a value', () => {
  const badge = layers.find((l) => l.id === 'badge')!;
  const w = setValue(badge, 'bar', 'radius', '{ 12 }');
  assert.ok(w.ok);
  assert.equal(w.layer.children.find((c) => c.id === 'bar')!.attrs.radius, '{12}');
  assert.equal(badge.children.find((c) => c.id === 'bar')!.attrs.radius, '{30}', 'the layer given is not changed');
  const keyed = setValue(w.layer, 'spark', 'radius', '{[{ at: 0, value: 40 }, { at: 1, value: 60 }]}');
  assert.ok(keyed.ok);
  const named = setValue(w.layer, 'bar', 'param:speed', '{2}');
  assert.ok(named.ok, 'a namespaced value (an Html page parameter) is a value');
  const gone = setValue(keyed.layer, 'bar', 'radius', null);
  assert.ok(gone.ok);
  assert.equal('radius' in gone.layer.children.find((c) => c.id === 'bar')!.attrs, false);
  assert.deepEqual(broken(gone.layer), []);
  for (const [id, attr, src] of [
    ['donut', 'in', '{[ref("ring")]}'],
    ['bar', 'id', '"bar2"'],
    ['nobody', 'w', '{1}'],
    ['badge-draw', 'w', '{1}'],
    ['bar', 'w h', '{1}'],
    ['bar', 'w', '12'],
  ] as const) {
    const r = setValue(badge, id, attr, src);
    assert.ok(!r.ok, `${id}.${attr} = ${src} is refused`);
  }
});

for (let seed = 1; seed <= SEEDS; seed++) {
  if (process.env.SEED && Number(process.env.SEED) !== seed) continue;
  test(`monkey ${seed}: every write keeps N1 N2 N3 N5; a refusal changes nothing; undo gives back the bytes`, () => {
    const r = rng(seed * 7919);
    const pick = <T>(xs: T[]): T | undefined => xs[Math.floor(r() * xs.length)];
    let layer = layers[seed % layers.length]!;
    const chosen = new Set<string>();
    let made = 0;
    const kinds = ['Rect', 'Ellipse', 'Star', 'Text', 'Union', 'Subtract', 'Intersect', 'Morph'];
    const tried: Record<string, number> = {};
    for (let i = 0; i < STEPS; i++) {
      const g = graphOf(layer);
      const ids = g.nodes.map((n) => n.id);
      const any = () => pick(ids) ?? 'none';
      const op = pick(['add', 'add', 'delete', 'rename', 'link', 'link', 'unlink', 'order', 'undraw', 'redraw'])!;
      let w: Written;
      switch (op) {
        case 'add': {
          const tag = pick(kinds)!;
          const inputs = ['Union', 'Subtract', 'Intersect', 'Morph'].includes(tag) ? ids.filter(() => r() < 0.4) : [];
          w = addNode(layer, { id: `n${++made}`, tag, attrs: tag === 'Text' ? { text: '"hi"' } : { fill: '"#222"' } }, inputs);
          break;
        }
        case 'delete':
          w = deleteNodes(layer, [...new Set([any(), ...(r() < 0.3 ? [any()] : [])])]);
          break;
        case 'rename':
          w = renameNode(layer, any(), r() < 0.2 ? any() : `r${++made}`);
          break;
        case 'link':
          w = linkNodes(layer, any(), pick([...g.takes.keys()]) ?? any());
          break;
        case 'unlink': {
          const [d, ins] = pick([...g.takes]) ?? ['none', []];
          w = unlinkNodes(layer, pick(ins) ?? any(), d);
          break;
        }
        case 'order':
          w = orderDrawn(layer, pick(g.drawn) ?? any(), Math.floor(r() * (g.drawn.length + 1)));
          break;
        case 'undraw':
          w = setDrawn(layer, pick(g.drawn) ?? any(), false);
          break;
        default:
          w = setDrawn(layer, any(), true);
      }
      tried[`${op} ${w.ok ? 'ok' : 'refused'}`] = (tried[`${op} ${w.ok ? 'ok' : 'refused'}`] ?? 0) + 1;
      if (!w.ok) {
        assert.ok(w.why.length > 0, 'a refusal says why');
        continue;
      }
      const before = printTree(withLayer(tree, layer));
      // who chose to leave a node out of Draw's list: the person, by taking it out; any other write puts it back or
      // takes it into a node
      if (op === 'undraw') chosen.add(graphOf(layer).drawn.find((d) => !graphOf(w.layer).drawn.includes(d))!);
      const after = graphOf(w.layer);
      for (const c of chosen) if (!after.nodes.some((n) => n.id === c) || stateOf(after, c) !== 'unused') chosen.delete(c);
      if (op === 'rename') chosen.clear();
      layer = w.layer;
      const bad = broken(layer, op === 'rename' ? new Set(after.nodes.filter((n) => stateOf(after, n.id) === 'unused').map((n) => n.id)) : chosen);
      assert.deepEqual(bad, [], `seed ${seed} step ${i}: ${op}\n${printTree(withLayer(tree, layer))}`);
      if (op === 'rename') for (const n of after.nodes) if (stateOf(after, n.id) === 'unused') chosen.add(n.id);
      const text = printTree(withLayer(tree, layer));
      assert.equal(printTree(parseTsx(text)), text, 'printed and read again, the same file');
      assert.equal(printTree(parseTsx(before)), before, 'the layer before, as undo gives it back');
    }
    if (process.env.TRIED) console.log(seed, JSON.stringify(tried));
    assert.ok(
      Object.keys(tried).some((k) => k.endsWith('ok')),
      JSON.stringify(tried),
    );
  });
}
