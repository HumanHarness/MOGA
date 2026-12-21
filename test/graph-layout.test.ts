// Laying a layer's graph out again (studio/features/graph-layout.ts; graph-view.md): on every fixture layer, with a
// group drawn round some boxes and placed at random, a layout keeps each box in or out of the group it was in, no two
// boxes or blocks overlap, each box stands right of every box that feeds it (where neither is in a group), and the
// group is fitted round its boxes. A group picked lays out its inside only; boxes picked move only those.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import type { Frame } from '../core/node-places.ts';
import { BOX_W, boxHeight, layerGraph, splicePlaces, type Box } from '../studio/features/graph-model.ts';
import { layOut, members, sideLink } from '../studio/features/graph-layout.ts';

const DIR = path.join(import.meta.dirname, '../engine/fixture/source');
const layersIn = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Layer' ? [e, ...layersIn(e.children)] : layersIn(e.children)));
const layers = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx'))
  .flatMap((f) => layersIn(parseTsx(fs.readFileSync(path.join(DIR, f), 'utf8')).root).map((l) => ({ name: `${f} ${l.id}`, l })))
  .filter((x) => x.l.children.length >= 3);

let seed = 7;
const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The layer's boxes scattered, and a group drawn round the first two. */
function scattered(l: TsxEl): { boxes: Box[]; wires: ReturnType<typeof layerGraph>['wires']; frames: Frame[] } {
  const g = layerGraph(l, null);
  const boxes = g.boxes.map((b, i) => ({ ...b, x: i < 2 ? 1000 + i * 10 : Math.round(r() * 800), y: i < 2 ? 1000 + i * 10 : Math.round(r() * 800) }));
  return { boxes, wires: g.wires, frames: [{ id: 'f', title: 'f', x: 990, y: 990, w: 300, h: 300 }] };
}

test('a splice in scattered rows never moves the source or puts a moved box over another', () => {
  let state = 2292;
  const point = () => Math.round(((state = (state * 16807) % 2147483647) / 2147483647) * 800);
  for (const { name, l } of layers) {
    const graph = layerGraph(l, null);
    const boxes = graph.boxes;
    if (boxes.length < 3) continue;
    for (let i = 0; i < 12; i++) {
      const row = boxes.map((b) => ({ ...b, x: point(), y: point() }));
      const source = row[0]!;
      const node = row[1]!;
      const changes = splicePlaces({ ...graph, boxes: row }, node.id, source.id, { x: source.x + i, y: source.y });
      assert.ok(changes[node.id]);
      assert.equal(changes[source.id], undefined);
      const result = row.map((b) => ({ ...b, ...changes[b.id], w: BOX_W, h: boxHeight(b) }));
      for (const a of result) if (changes[a.id]) for (const b of result) if (a !== b) assert.ok(!overlap(a, b), name);
    }
  }
});

test('a layout of everything keeps each box in or out of its group, overlaps nothing and fits the group', () => {
  assert.ok(layers.length > 5, `layers: ${layers.length}`);
  for (const { name, l } of layers) {
    const g = scattered(l);
    const before = members(g.boxes, g.frames);
    const laid = layOut(g.boxes, g.wires, g.frames, null);
    const boxes = g.boxes.map((b) => ({ ...b, ...laid.at[b.id]! }));
    assert.equal(Object.keys(laid.at).length, boxes.length, `${name}: every box placed`);
    const after = members(boxes, laid.frames);
    for (const b of boxes) assert.equal(after.get(b.id), before.get(b.id), `${name}: ${b.id} stays in or out of the group`);
    const rects = boxes.map((b) => ({ id: b.id, x: b.x, y: b.y, w: BOX_W, h: boxHeight(b) }));
    for (const a of rects) for (const c of rects) if (a.id < c.id) assert.ok(!overlap(a, c), `${name}: ${a.id} and ${c.id} overlap`);
    const f = laid.frames[0]!;
    for (const b of rects.filter((x) => before.get(x.id)))
      assert.ok(b.x >= f.x && b.y >= f.y && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h, `${name}: ${b.id} inside its fitted group`);
    for (const b of rects.filter((x) => !before.get(x.id))) assert.ok(!overlap(b, f), `${name}: ${b.id} is not under the group`);
    for (const w of g.wires.filter((w) => !w.through && !before.get(w.from) && !before.get(w.to) && w.from !== w.to))
      assert.ok(laid.at[w.from]!.x < laid.at[w.to]!.x, `${name}: ${w.from} left of ${w.to}`);
  }
});

test('a group picked lays out only its inside; boxes picked move only those', () => {
  for (const { name, l } of layers) {
    const g = scattered(l);
    const one = layOut(g.boxes, g.wires, g.frames, { frame: 'f' });
    assert.deepEqual(
      Object.keys(one.at).sort(),
      g.boxes
        .slice(0, 2)
        .map((b) => b.id)
        .sort(),
      `${name}: only the group's boxes`,
    );
    assert.equal(one.frames.length, 1);
    const ids = g.boxes.slice(2, 4).map((b) => b.id);
    const some = layOut(g.boxes, g.wires, g.frames, { nodes: ids });
    assert.deepEqual(Object.keys(some.at).sort(), [...ids].sort(), `${name}: only the boxes picked`);
    assert.equal(some.frames.length, 0);
  }
});

test("the cut tool's stroke cuts the wires it crosses, and only those", async () => {
  const { crossed } = await import('../studio/features/graph-layout.ts');
  const line = (a: [number, number], b: [number, number]) =>
    Array.from({ length: 9 }, (_, i) => ({ x: a[0] + ((b[0] - a[0]) * i) / 8, y: a[1] + ((b[1] - a[1]) * i) / 8 }));
  const wires = [
    { wire: 'top', points: line([0, 0], [100, 0]) },
    { wire: 'low', points: line([0, 50], [100, 50]) },
    { wire: 'far', points: line([200, 0], [300, 0]) },
  ];
  assert.deepEqual(
    crossed(wires, [
      { x: 50, y: -10 },
      { x: 50, y: 60 },
    ]),
    ['top', 'low'],
  );
  assert.deepEqual(
    crossed(wires, [
      { x: 50, y: -10 },
      { x: 55, y: 20 },
    ]),
    ['top'],
  );
  assert.deepEqual(
    crossed(wires, [
      { x: 150, y: -10 },
      { x: 150, y: 60 },
    ]),
    [],
  );
});

test('a note links to a box by the sides that face each other, its ends as near each other as those sides allow', () => {
  const note = { x: 300, y: 200, w: 220, h: 88 };
  // a box to the left, level with the note: the note's left side to the box's right side
  const [a, , , b] = sideLink(note, { x: 40, y: 190, w: 208, h: 100 });
  assert.deepEqual(a, { x: 300, y: 240 });
  assert.deepEqual(b, { x: 248, y: 244 });
  // a box straight above: the note's top to the box's bottom
  const [c, c1, , d] = sideLink(note, { x: 300, y: 20, w: 208, h: 100 });
  assert.equal(c.y, 200);
  assert.equal(d.y, 120);
  assert.ok(c1.y < c.y);
});

test('short wires leave unrelated boxes and their group alone in either direction', () => {
  const g = layerGraph(layers.find(({ name }) => name === 'layers.tsx title')!.l, null);
  for (const direction of [1, -1]) {
    const source = g.boxes.find((b) => b.id === 'title-draw')!;
    source.x = 1500;
    const target = g.boxes.find((b) => b.id === 'title-shadow')!;
    target.x = source.x + direction * 248;
    target.y = source.y;
    const other = { ...source, id: 'other', x: source.x + direction * 496 };
    const frame = { id: 'group', title: '', of: ['other'], x: other.x - 10, y: other.y - 10, w: BOX_W + 20, h: boxHeight(other) + 20, placed: true };
    const boxes = [source, target, other, g.boxes.find((b) => b.id === 'title-glow')!];
    const at = splicePlaces({ ...g, boxes, frames: [frame] }, 'title-glow', source.id, { x: source.x + direction * 100, y: source.y });
    assert.equal(at.other, undefined);
    assert.ok(direction * (at['title-glow']!.x - source.x) >= BOX_W);
    assert.ok(direction * (at[target.id]!.x - at['title-glow']!.x) >= BOX_W);
    for (const b of Object.values(at)) assert.ok(b.x + BOX_W <= frame.x || b.x >= frame.x + frame.w);
  }
});
