// The node search's list (studio/features/graph-find.ts): over every fixture layer, each row a wire let go from an output
// offers is written as offered (a new node taking it, or the wire to an input), a new kind left out is one the core
// refuses, and words and chips narrow the list as the search box says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { addNode, linkNodes, setDrawn, type NodeEdit } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { FIND_KINDS, findMatch, findRows, type Found } from '../studio/features/graph-find.ts';
import { newId, STARTS } from '../studio/features/graph-gesture.ts';
import { layerGraph } from '../studio/features/graph-model.ts';

const DIR = path.join(import.meta.dirname, '../engine/fixture/source');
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
      const rows = findRows(l, g.boxes, { from: b.id, taking: null });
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
  const rows = findRows(l, g.boxes, { from: null, taking: null });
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
    const with_ = findRows(l, g.boxes, { from: null, taking: taking.node });
    const u = with_.find((f) => f.kind === 'new' && f.tag === 'Union') as Extract<Found, { kind: 'new' }>;
    assert.deepEqual(u.inputs, [taking.node]);
    assert.equal(u.why, undefined);
  }
});

test('words and chips narrow the list; what cannot be added now comes last', () => {
  const { l } = layers.find((x) => x.name.endsWith(' badge'))!;
  const g = layerGraph(l, null);
  const rows = findRows(l, g.boxes, { from: null, taking: null });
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
