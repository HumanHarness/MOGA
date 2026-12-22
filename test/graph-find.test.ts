// The node search's list (studio/features/graph-find.ts): over every fixture layer, each row a wire let go from an output
// offers is written as offered (a new node taking it, or the wire to an input), a new kind left out is one the core
// refuses, and words and chips narrow the list as the search box says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { compileTsxSources } from '../ops/tsx-compile.ts';
import { addNode, linkNodes, setDrawn, type NodeEdit } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { FIND_EFFECTS, FIND_KINDS, findMatch, findRows, type Found } from '../studio/features/graph-find.ts';
import { newId, STARTS } from '../studio/features/graph-gesture.ts';
import { layerGraph } from '../studio/features/graph-model.ts';

const DIR = path.join(import.meta.dirname, '../engine/fixture/source');
// the effects a fixture may import, by their paths in the repository
const LIBRARY = path.join(DIR, '../../library/shaders');
const library = Object.fromEntries(
  fs
    .readdirSync(LIBRARY)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => [`engine/library/shaders/${f}`, fs.readFileSync(path.join(LIBRARY, f), 'utf8')]),
);
const layers = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx'))
  .flatMap((f) => {
    const walk = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Layer' ? [e, ...walk(e.children)] : walk(e.children)));
    return walk(parseTsx(fs.readFileSync(path.join(DIR, f), 'utf8')).root).map((l) => ({ name: `${f} ${l.id}`, l }));
  });

const apply = (l: TsxEl, e: NodeEdit) =>
  e.edit === 'link' ? linkNodes(l, e.from, e.to) : e.edit === 'drawn' ? setDrawn(l, e.node, e.drawn) : assert.fail(`unexpected ${e.edit}`);

test('from an output: every new kind offered is added taking it, every kind left out is refused, every wire offered is written', () => {
  let offered = 0;
  for (const { name, l } of layers) {
    const g = layerGraph(l, null);
    for (const b of g.boxes.filter((x) => x.out)) {
      const rows = findRows(l, g.boxes, { from: b.id, taking: [] });
      for (const f of rows) {
        offered++;
        if (f.kind === 'new') {
          assert.equal(f.why, undefined, `${name} ${b.id} ${f.tag}`);
          assert.deepEqual(f.inputs, [b.id]);
          assert.ok(
            addNode(
              l,
              {
                id: newId(
                  f.tag,
                  l.children.map((c) => c.id),
                ),
                tag: f.tag,
                attrs: STARTS[f.tag] ?? {},
              },
              [b.id],
            ).ok,
          );
        } else if (f.kind === 'wire') assert.ok(apply(l, f.edit).ok, `${name} ${b.id} → ${f.node}.${f.port}`);
        else assert.fail('no node to go to from a wire');
      }
      for (const tag of FIND_KINDS.filter((k) => !rows.some((f) => f.kind === 'new' && f.tag === k)))
        assert.equal(
          addNode(
            l,
            {
              id: newId(
                tag,
                l.children.map((c) => c.id),
              ),
              tag,
              attrs: STARTS[tag] ?? {},
            },
            [b.id],
          ).ok,
          false,
          `${name} ${b.id} ${tag}`,
        );
    }
  }
  assert.ok(offered > 20);
});

test('opened elsewhere: every kind is listed, one that needs an input says why, and the nodes are there to go to', () => {
  const { l } = layers.find((x) => x.name.endsWith(' badge'))!;
  const g = layerGraph(l, null);
  const rows = findRows(l, g.boxes, { from: null, taking: [] });
  assert.deepEqual(
    rows.filter((f) => f.kind === 'new').map((f) => f.tag),
    FIND_KINDS,
  );
  const union = rows.find((f) => f.kind === 'new' && f.tag === 'Union') as Extract<Found, { kind: 'new' }>;
  assert.match(union.why!, /takes/);
  assert.equal((rows.find((f) => f.kind === 'new' && f.tag === 'Rect') as Extract<Found, { kind: 'new' }>).why, undefined);
  assert.deepEqual(
    rows.filter((f) => f.kind === 'node').map((f) => (f.kind === 'node' ? f.node : '')),
    g.boxes.map((b) => b.id),
  );
  // the node picked is what a kind that takes others takes
  const taking = rows.find((f) => f.kind === 'node' && f.tag === 'Ellipse');
  if (taking?.kind === 'node') {
    const with_ = findRows(l, g.boxes, { from: null, taking: [taking.node] });
    const u = with_.find((f) => f.kind === 'new' && f.tag === 'Union') as Extract<Found, { kind: 'new' }>;
    assert.deepEqual(u.inputs, [taking.node]);
    assert.equal(u.why, undefined);
  }
});

test('words and chips narrow the list; what cannot be added now comes last', () => {
  const { l } = layers.find((x) => x.name.endsWith(' badge'))!;
  const g = layerGraph(l, null);
  const rows = findRows(l, g.boxes, { from: null, taking: [] });
  assert.deepEqual(
    findMatch(rows, 'ell', ['new']).map((f) => f.tag),
    ['Ellipse'],
  );
  assert.ok(findMatch(rows, '', ['here']).every((f) => f.kind === 'node'));
  assert.ok(findMatch(rows, '', ['Pixel']).every((f) => f.gives === 'Pixel'));
  assert.ok(findMatch(rows, '', ['Pixel']).some((f) => f.kind === 'node' && f.tag === 'Draw'));
  const both = findMatch(rows, '', ['Path', 'Vector']);
  assert.ok(both.some((f) => f.gives === 'Path') && both.some((f) => f.gives === 'Vector'));
  assert.deepEqual(findMatch(rows, 'zzz', []), []);
  const all = findMatch(rows, '', ['new']);
  const firstOff = all.findIndex((f) => f.kind === 'new' && !!f.why);
  assert.ok(firstOff > 0 && all.slice(firstOff).every((f) => f.kind === 'new' && !!f.why));
  // an exact kind before one it only starts
  assert.equal(findMatch(rows, 'row', ['new'])[0]!.tag, 'Row');
});

test('effects: listed by a person, added into the chain after the picture picked, and found by the words a person calls them', () => {
  const { l } = layers.find((x) => x.name.endsWith(' title'))!;
  const g = layerGraph(l, null);
  const draw = l.children.find((c) => c.tag === 'Draw')!.id;
  const output = () => l.children.find((c) => c.tag === 'Output')!;
  const rows = findRows(l, g.boxes, { from: null, taking: [] });
  for (const tag of FIND_EFFECTS) {
    const f = rows.find((x) => x.kind === 'new' && x.tag === tag) as Extract<Found, { kind: 'new' }>;
    assert.equal(f.why, undefined, tag);
    assert.equal(f.gives, 'Pixel');
  }
  // with Draw picked, a new effect takes Draw, and what took Draw takes the new effect
  const picked = findRows(l, g.boxes, { from: null, taking: [draw] });
  const glow = picked.find((f) => f.kind === 'new' && f.tag === 'Glow') as Extract<Found, { kind: 'new' }>;
  assert.deepEqual(glow.inputs, [draw]);
  const w = addNode(l, { id: 'glow9', tag: 'Glow', attrs: STARTS.Glow }, glow.inputs);
  assert.ok(w.ok);
  if (w.ok) {
    const added = w.layer.children.find((c) => c.id === 'glow9')!;
    assert.match(added.attrs.in!, new RegExp(`ref\\(['"]${draw}['"]\\)`));
    const took = w.layer.children.filter((c) => c.id !== 'glow9' && /ref\(['"]glow9['"]\)/.test(c.attrs.in ?? ''));
    assert.equal(took.length, 1);
  }
  // a vector node picked is not a picture: the effect goes at the end of the chain, after what Output shows
  const rect = g.boxes.find((b) => b.tag === 'Rect');
  if (rect) {
    const f = findRows(l, g.boxes, { from: null, taking: [rect.id] }).find((x) => x.kind === 'new' && x.tag === 'Blur') as Extract<Found, { kind: 'new' }>;
    assert.deepEqual(f.inputs, []);
  }
  assert.ok(output());
  // 发光 finds the Glow by the words the Studio calls it
  const named = (f: Found) => (f.kind === 'new' && f.tag === 'Glow' ? ['发光：让画面向外晕开光'] : []);
  assert.deepEqual(
    findMatch(rows, '发光', ['new'], named).map((f) => f.tag),
    ['Glow'],
  );
});

test('every kind the search adds, with what it starts with, compiles without an error', async () => {
  const swap = (els: TsxEl[], l: TsxEl): TsxEl[] => els.map((e) => (e.id === l.id ? l : { ...e, children: swap(e.children, l) }));
  const seen = new Set<string>();
  for (const { name, l } of layers) {
    const file = name.split(' ')[0]!;
    const tree = parseTsx(fs.readFileSync(path.join(DIR, file), 'utf8'));
    const g = layerGraph(l, null);
    const opens = [
      { from: null, taking: [] },
      ...g.boxes.map((b) => ({ from: null, taking: [b.id] })),
      // two boxes picked, for what takes two (a Subtract, a Morph)
      ...g.boxes.flatMap((a) => g.boxes.filter((b) => b.id > a.id).map((b) => ({ from: null, taking: [a.id, b.id] }))),
      ...g.boxes.filter((b) => b.out).map((b) => ({ from: b.id, taking: [] })),
    ];
    for (const at of opens)
      for (const f of findRows(l, g.boxes, at)) {
        if (f.kind !== 'new' || f.why || seen.has(f.tag)) continue;
        const w = addNode(
          l,
          {
            id: newId(
              f.tag,
              l.children.map((c) => c.id),
            ),
            tag: f.tag,
            attrs: STARTS[f.tag] ?? {},
          },
          f.inputs,
        );
        assert.ok(w.ok, `${name} ${f.tag}`);
        if (!w.ok) continue;
        const entry = `engine/fixture/source/${file}`;
        const sources = { ...library, [entry]: printTsx({ ...tree, root: swap(tree.root, w.layer) }) };
        const errors = (await compileTsxSources(entry, sources)).diagnostics.filter((d) => d.severity === 'error');
        assert.deepEqual(
          errors.map((d) => `${d.code}: ${d.message}`),
          [],
          `${name} + ${f.tag}`,
        );
        seen.add(f.tag);
      }
  }
  assert.deepEqual(
    FIND_KINDS.filter((k) => !seen.has(k)),
    [],
    'a kind the fixtures never let the search add',
  );
});
