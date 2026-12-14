// Where the graph view draws each box and the frames a person draws (core/node-places.ts; nodes.md, place_nodes and
// N7): random writes to a layer's nodes (core/node-edits.ts) interleaved with boxes moved and frames drawn, moved,
// resized, renamed and deleted. After every step the file names only nodes that exist and every node has a place
// (N7), a place written once is never moved by anything but a move of it or its frame, and the TSX is not touched by
// a move. Two copies moving two boxes at once both keep their move through live sync's JSON merge
// (core/sync-patch.ts). Seeded: SEED=7 replays one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { applyAll, diff } from '../core/sync-patch.ts';
import { addNode, deleteNodes, graphOf, linkNodes, renameNode, unlinkNodes, type Written } from '../core/node-edits.ts';
import { autoPlace, editFrame, emptyFile, inside, keepPlaces, placeNodes, strayPlaces, type GraphFile } from '../core/node-places.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const tree = parseTsx(fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8'));
const LAYERS = tree.root[0]!.children.filter((c) => c.tag === 'Layer');
const SEEDS = Number(process.env.SEEDS ?? 30);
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

test('every node of a new file gets a place, Draw and Output after the nodes they take', () => {
  const f = keepPlaces(emptyFile(), LAYERS);
  assert.deepEqual(strayPlaces(f, LAYERS), []);
  const badge = f.layers.badge!.nodes;
  assert.ok(badge['badge-draw']!.x > badge.spark!.x);
  assert.ok(badge['badge-out']!.x > badge['badge-draw']!.x);
});

test('a note or frame added to a placed layer gets no box place: the graph view places it by what it is about', () => {
  const placed = keepPlaces(emptyFile(), LAYERS);
  const badge = parseTsx(
    fs
      .readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8')
      .replace(
        '<Ellipse id="ring"',
        '<Note id="note1" about={[ref("donut")]} text="a" />\n      <Section id="frame1" of={[ref("bar")]} title="g" />\n      <Ellipse id="ring"',
      ),
  ).root[0]!.children.filter((c) => c.tag === 'Layer');
  const nodes = keepPlaces(placed, badge).layers.badge!.nodes;
  assert.equal(nodes.note1, undefined);
  assert.equal(nodes.frame1, undefined);
  assert.ok(nodes.spark);
});

test('boxes placed by their heights never overlap in a column; without heights, a row of 120', () => {
  const layer = LAYERS[0]!;
  const g = graphOf(layer);
  const tall = (id: string) => 100 + id.length * 10;
  const at = autoPlace(g, layer, {}, tall);
  const byCol = new Map<number, string[]>();
  for (const [id, xy] of Object.entries(at)) byCol.set(xy.x, [...(byCol.get(xy.x) ?? []), id]);
  for (const ids of byCol.values()) {
    const sorted = ids.sort((a, b) => at[a]!.y - at[b]!.y);
    for (let i = 1; i < sorted.length; i++) assert.equal(at[sorted[i]!]!.y, at[sorted[i - 1]!]!.y + tall(sorted[i - 1]!) + 24);
  }
  const plain = autoPlace(g, layer, {});
  for (const ids of byCol.values()) {
    const sorted = ids.sort((a, b) => plain[a]!.y - plain[b]!.y);
    for (let i = 1; i < sorted.length; i++) assert.equal(plain[sorted[i]!]!.y - plain[sorted[i - 1]!]!.y, 120);
  }
  // keepPlaces passes the heights on, by layer
  const kept = keepPlaces(emptyFile(), [layer], {}, (l, id) => (assert.equal(l, layer.id), tall(id)));
  assert.deepEqual(kept.layers[layer.id]!.nodes, at);
});

test('a frame moved takes the boxes in it, and only those', () => {
  let f = keepPlaces(emptyFile(), LAYERS);
  const p = f.layers.badge!;
  const first = Object.entries(p.nodes)[0]!;
  f = editFrame(f, 'badge', { add: { id: 'fr1', x: first[1].x - 10, y: first[1].y - 10, w: 100, h: 60, title: '形状' } });
  const held = inside(f.layers.badge!, f.layers.badge!.frames[0]!);
  assert.deepEqual(held, [first[0]]);
  const g = editFrame(f, 'badge', { move: 'fr1', dx: 300, dy: 40 });
  for (const [id, xy] of Object.entries(g.layers.badge!.nodes)) {
    const was = f.layers.badge!.nodes[id]!;
    assert.deepEqual(xy, held.includes(id) ? { x: was.x + 300, y: was.y + 40 } : was);
  }
});

test('two copies moving two boxes at once both keep their move', () => {
  const base = keepPlaces(emptyFile(), LAYERS);
  const a = placeNodes(base, LAYERS[0]!, { ring: { x: 999, y: 1 } });
  const b = placeNodes(base, LAYERS[0]!, { bar: { x: 2, y: 888 } });
  const files = { 'compositions/layers.graph.json': structuredClone(base) as unknown };
  applyAll(files, diff('compositions/layers.graph.json', base, a));
  applyAll(files, diff('compositions/layers.graph.json', base, b));
  const got = (files['compositions/layers.graph.json'] as GraphFile).layers.badge!.nodes;
  assert.deepEqual(got.ring, { x: 999, y: 1 });
  assert.deepEqual(got.bar, { x: 2, y: 888 });
});

for (let seed = 1; seed <= SEEDS; seed++) {
  if (process.env.SEED && Number(process.env.SEED) !== seed) continue;
  test(`monkey ${seed}: places follow the nodes (N7); only a move moves a box`, () => {
    const r = rng(seed * 104729);
    const pick = <T>(xs: T[]): T | undefined => xs[Math.floor(r() * xs.length)];
    let layers: TsxEl[] = LAYERS.map((l) => structuredClone(l));
    let f = keepPlaces(emptyFile(), layers);
    let made = 0;
    for (let i = 0; i < STEPS; i++) {
      const li = Math.floor(r() * layers.length);
      const layer = layers[li]!;
      const ids = graphOf(layer).nodes.map((n) => n.id);
      const any = () => pick(ids) ?? 'none';
      const op = pick(['add', 'delete', 'rename', 'link', 'unlink', 'move', 'frame', 'frame-move', 'frame-edit'])!;
      const before = structuredClone(f);
      const tsxBefore = JSON.stringify(layers);
      let w: Written | null = null;
      let renamed: Record<string, Record<string, string>> = {};
      switch (op) {
        case 'add':
          w = addNode(layer, { id: `n${++made}`, tag: pick(['Rect', 'Ellipse', 'Union'])! }, r() < 0.5 ? ids.slice(0, 1) : []);
          break;
        case 'delete':
          w = deleteNodes(layer, [any()]);
          break;
        case 'rename': {
          const from = any();
          const to = `r${++made}`;
          w = renameNode(layer, from, to);
          renamed = { [layer.id]: { [from]: to } };
          break;
        }
        case 'link':
          w = linkNodes(layer, any(), pick([...graphOf(layer).takes.keys()]) ?? any());
          break;
        case 'unlink': {
          const [d, ins] = pick([...graphOf(layer).takes]) ?? ['none', []];
          w = unlinkNodes(layer, pick(ins) ?? any(), d);
          break;
        }
        case 'move':
          f = placeNodes(f, layer, { [any()]: { x: r() * 900, y: r() * 600 } });
          break;
        case 'frame':
          f = editFrame(f, layer.id, { add: { id: `f${++made}`, x: r() * 600, y: r() * 400, w: 100 + r() * 400, h: 80 + r() * 300, title: '框' } });
          break;
        case 'frame-move': {
          const fr = pick(f.layers[layer.id]!.frames);
          if (fr) f = editFrame(f, layer.id, { move: fr.id, dx: r() * 200 - 100, dy: r() * 200 - 100 });
          break;
        }
        default: {
          const fr = pick(f.layers[layer.id]!.frames);
          if (fr)
            f = editFrame(
              f,
              layer.id,
              pick([
                { resize: fr.id, w: r() * 500, h: r() * 400 },
                { resize: fr.id, w: r() * 500, h: r() * 400, x: r() * 300, y: r() * 300 },
                { rename: fr.id, title: '改名' },
                { remove: fr.id },
              ])!,
            );
        }
      }
      if (w) {
        if (!w.ok) continue;
        layers = layers.map((l, k) => (k === li ? w.layer : l));
        f = keepPlaces(f, layers, renamed);
        // a write to the nodes moves no box that stays
        for (const [id, xy] of Object.entries(before.layers[layer.id]!.nodes)) {
          const now = renamed[layer.id]?.[id] ?? id;
          const after = f.layers[layer.id]!.nodes[now];
          if (after) assert.deepEqual(after, xy, `seed ${seed} step ${i}: ${op} moved ${id}`);
        }
      } else {
        assert.equal(JSON.stringify(layers), tsxBefore, 'a move in the graph view writes no TSX');
      }
      assert.deepEqual(strayPlaces(f, layers), [], `seed ${seed} step ${i}: ${op}`);
      for (const p of Object.values(f.layers)) for (const xy of Object.values(p.nodes)) assert.ok(Number.isInteger(xy.x) && Number.isInteger(xy.y));
    }
  });
}

test("the composition's own places: none made up, a child gone loses its place, a layer id never stands for it", () => {
  const comp = tree.root[0]!;
  const f = keepPlaces(emptyFile(), LAYERS, {}, undefined, { el: comp });
  assert.equal(f.composition, undefined);
  let g = placeNodes(f, comp, { badge: { x: 1, y: 2 }, nope: { x: 0, y: 0 } });
  g = editFrame(g, null, { add: { id: 'fr', x: 0, y: 0, w: 300, h: 300, title: '开场' } });
  assert.deepEqual(g.composition!.nodes, { badge: { x: 1, y: 2 } });
  assert.equal(g.layers.badge!.frames.length, 0);
  assert.deepEqual(strayPlaces(g, LAYERS, comp), []);
  const without = { ...comp, children: comp.children.filter((c) => c.id !== 'badge') };
  const kept = keepPlaces(g, LAYERS.slice(1), {}, undefined, { el: without });
  assert.deepEqual(kept.composition, { nodes: {}, frames: g.composition!.frames });
  assert.deepEqual(strayPlaces(g, LAYERS, without), ['composition/badge']);
});
