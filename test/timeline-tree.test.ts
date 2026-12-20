// A composition in TSX on the timeline (studio/features/timeline-tree.ts, docs/decisions/nodes.md TB9): its rows nest
// as its tree does, an element's children shown only while it is open, a layer's nodes in the order written, any other
// element's children as given (top first). The timeline_rows answer of a real file, and a monkey over random trees and
// random opened sets.
import { tsxParamAt } from '../studio/features/tsx-sample.ts';
import { tsxParams } from '../studio/features/tsx-keys.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { readOutline } from '../core/pen-edit.ts';
import type { ElementParams } from '../core/params.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { TimelineRow, TimelineRows } from '../core/timeline-edit-rpc.ts';
import { treeRows, tsxKeyToggle } from '../studio/features/timeline-tree.ts';

const LAYERS = fs.readFileSync(path.resolve(import.meta.dirname, '../engine/fixture/source/layers.tsx'), 'utf8');

async function layersRows() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'layers.tsx'), LAYERS);
  const ctx = createContext(dir);
  return { ctx, r: (await registry.run('timeline_rows', { composition: 'compositions/layers.tsx' }, ctx)) as TimelineRows };
}

test('closed, a composition in TSX shows its layers alone; a layer opened shows its nodes in the order written', async () => {
  const { r } = await layersRows();
  assert.deepEqual(
    treeRows(r.rows, () => false).map((x) => [x.id, x.depth]),
    [
      ['dots', 0],
      ['title', 0],
      ['badge', 0],
    ],
  );
  const open = treeRows(r.rows, (id) => id === 'title');
  assert.deepEqual(
    open.map((x) => x.id),
    ['dots', 'title', 'title/plate', 'title/words', 'title/title-draw', 'title/title-shadow', 'title/title-glow', 'title/title-out', 'badge'],
  );
  assert.ok(open.filter((x) => x.id.startsWith('title/')).every((x) => x.depth === 1));
});

test("a node's values are read by its row's id, and its keyframes written by it", async () => {
  const { ctx } = await layersRows();
  const C = 'compositions/layers.tsx';
  await registry.run('set_param', { composition: C, element: 'title/plate', name: 'w', value: 300, t: 0 }, ctx);
  await registry.run('set_param', { composition: C, element: 'title/plate', name: 'w', value: 500, t: 1 }, ctx);
  await registry.run('move_keyframes', { composition: C, keys: [{ element: 'title/plate', value: 'w', t: 1 }], by: 6 }, ctx);
  const p = (await registry.run('element_params', { composition: C, element: 'title/plate' }, ctx)) as {
    params: { name: string; stops?: { t: number; v: unknown }[] }[];
  };
  assert.deepEqual(
    p.params.find((x) => x.name === 'w')!.stops!.map((s) => [s.t, s.v]),
    [
      [0, 300],
      [1.2, 500],
    ],
  );
  const r = (await registry.run('timeline_rows', { composition: C }, ctx)) as TimelineRows;
  assert.equal(r.rows.find((x) => x.id === 'title/plate')!.tsx!.keyed, true);
});

/** A random tree of rows as timeline_rows gives them: top first, each child naming its parent's row. */
function randomRows(rand: () => number): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let n = 0;
  const make = (parent: TimelineRow | null, depth: number): TimelineRow => {
    const own = `e${n++}`;
    const id = parent ? `${parent.id}/${own}` : own;
    const tag = depth < 2 && rand() < 0.5 ? (rand() < 0.5 ? 'Layer' : 'Group') : 'Rect';
    const row: TimelineRow = {
      id,
      label: own,
      clips: [],
      layer: parent ? ({ group: parent.id } as TimelineRow['layer']) : undefined,
      tsx: { path: `c/${id}`, tag, children: [], keyed: false },
    } as TimelineRow;
    rows.push(row);
    if (tag !== 'Rect') {
      const kids = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => make(row, depth + 1));
      row.tsx!.children = kids.map((k) => k.label!);
      // timeline_rows gives children top first: written last, drawn on top
      for (const k of kids) rows.splice(rows.indexOf(k), 1);
      const at = rows.indexOf(row) + 1;
      rows.splice(at, 0, ...kids.slice().reverse());
    }
    return row;
  };
  for (let i = 0; i < 1 + Math.floor(rand() * 4); i++) make(null, 0);
  return rows;
}

test('monkey: every row shown is under an open parent, right after it, one deeper; a layer keeps its order written', () => {
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let run = 0; run < 300; run++) {
    const rows = randomRows(rand);
    const open = new Set(rows.filter(() => rand() < 0.5).map((r) => r.id));
    const shown = treeRows(rows, (id) => open.has(id));
    const at = new Map(shown.map((r, i) => [r.id, i]));
    assert.equal(at.size, shown.length, 'no row twice');
    for (const r of rows) {
      const g = r.layer?.group;
      // shown exactly when every element it is in is shown and open
      const visible = g === undefined || (at.has(g) && open.has(g));
      assert.equal(at.has(r.id), visible, r.id);
    }
    for (const [i, r] of shown.entries()) {
      const g = r.layer?.group;
      if (g === undefined) {
        assert.equal(r.depth, 0);
        continue;
      }
      const p = shown[at.get(g)!]!;
      assert.equal(r.depth, p.depth + 1, r.id);
      // everything between its parent and it is deeper than its parent: the parent's own subtree
      for (let j = at.get(g)! + 1; j < i; j++) assert.ok(shown[j]!.depth > p.depth, `${r.id} after ${g}`);
    }
    for (const p of rows.filter((r) => r.tsx!.tag === 'Layer' && at.has(r.id) && open.has(r.id))) {
      const kids = shown.filter((r) => r.layer?.group === p.id).map((r) => r.label);
      assert.deepEqual(kids, p.tsx!.children, `${p.id} in the order written`);
    }
    for (const p of rows.filter((r) => r.tsx!.tag === 'Group' && at.has(r.id) && open.has(r.id))) {
      const kids = shown.filter((r) => r.layer?.group === p.id).map((r) => r.id);
      assert.deepEqual(
        kids,
        rows.filter((r) => r.layer?.group === p.id).map((r) => r.id),
        `${p.id} as given`,
      );
    }
  }
});

test("a value's diamond on an element in TSX: a keyframe of the value then; taken away; the last one, written at rest", () => {
  const a = { t: 0, v: 300 };
  const b = { t: 1, v: 500 };
  assert.deepEqual(tsxKeyToggle([], undefined, 0.5, 420), { op: 'set_param', input: { t: 0.5, value: 420 } });
  assert.deepEqual(tsxKeyToggle([a, b], b, 1, 500), { op: 'set_param', input: { t: 1, remove: true } });
  const enabled = { t: 0, v: true };
  assert.deepEqual(tsxKeyToggle([enabled], enabled, 0, true), { op: 'set_tsx_attr', value: '{true}' });
  assert.deepEqual(tsxKeyToggle([a], a, 0, 300), { op: 'set_tsx_attr', value: '{300}' });
  assert.deepEqual(tsxKeyToggle([{ t: 0, v: '#ff0000' }], { t: 0, v: '#ff0000' }, 0, '#ff0000'), { op: 'set_tsx_attr', value: '"#ff0000"' });
});
test('timeline and preview insert the sampled TSX path and paint on the same frame, preserving both endpoints', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const composition = 'compositions/Ink.tsx',
    element = 'Logo/Leaf';
  const a = 'M0 0 L10 10 L20 20 L30 30 L40 20 L50 10 L60 0 Z';
  const b = a.replace('L30 30', 'L30 80');
  fs.writeFileSync(
    path.join(dir, composition),
    `export default (<Composition id="Ink" width={960} height={540} fps={30} duration={4}>
    <Layer id="Logo" start={1}><Path id="Leaf" d="${a}" fill="#53D9AC" stroke="#124B56" strokeWidth={6}/>
    <Draw id="draw" in={[ref('Leaf')]}/><Output id="out" in={ref('draw')}/></Layer></Composition>);`,
  );
  const ctx = createContext(dir);
  const read = async () => (await registry.run('element_params', { composition, element }, ctx)) as ElementParams;
  const write = (name: string, t: number, value: unknown) => registry.run('set_param', { composition, element, name, t, value }, ctx);
  const tracks = [
    ['fill', '#53D9AC', '#d98453', '#96af80'],
    ['stroke', '#124B56', '#60d8f0', '#3992a3'],
    ['strokeWidth', 6, 36, 21],
    ['d', a, b, null],
  ] as const;
  const initial = await read();
  for (const [name, start, end] of tracks) {
    const x = initial.params.find((y) => y.name === name)!;
    assert.equal(x.value, start);
    await write(name, 0, x.value);
    await write(name, 2, end);
  }
  const p = await read();
  assert.equal(p.start, 1);
  const preview = tsxParams(composition, parseTsx(fs.readFileSync(path.join(dir, composition), 'utf8')));
  const sample = (x: ElementParams['params'][number], t: number) =>
    tsxParamAt(
      x,
      t,
      30,
      () => ({}),
      (s) => s,
    );
  for (const [name, , , middle] of tracks) {
    const x = p.params.find((y) => y.name === name)!;
    const at = sample(x, 2 - p.start);
    assert.equal(
      at,
      sample(
        preview.params.find((y) => y.prop === name)!,
        2,
      ),
    );
    if (name === 'd') assert.deepEqual(readOutline(String(at))?.points[3]?.point, [30, 55]);
    else assert.equal(at, middle);
    const edit = tsxKeyToggle(x.stops!, undefined, 1, at);
    assert.equal(edit.op, 'set_param');
    if (edit.op === 'set_param') await write(name, edit.input.t, edit.input.value);
  }
  const saved = await read();
  for (const [name, start, end] of tracks) {
    const x = saved.params.find((y) => y.name === name)!;
    assert.deepEqual(
      x.stops!.map((s) => s.t),
      [0, 1, 2],
    );
    assert.equal(x.stops![0]!.v, start);
    assert.equal(x.stops![2]!.v, end);
  }
});
