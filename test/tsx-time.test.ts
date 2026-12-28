// The timeline's edits of a TSX composition (core/tsx-time.ts, ops/registry/tsx-timeline.ts): an element moved keeps
// its keyframes with it; a head trim keeps what is on screen at its time (keyframes and a video's offset move back); a
// tail trim changes its duration; a cut makes two elements that play as the one did; every element has a time of its
// own, its keyframes counting from its start; keyframes moved, eased and removed; each refusal leaving the file as it
// was. Through the operations, as MCP and the Studio call them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { tsxPreview } from '../ops/engine-preview.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { timeEdit, windowOf } from '../core/tsx-time.ts';
import { findElement } from '../core/tsx-attr.ts';
import { literalKeys, valueOf } from '../core/tsx-values.ts';
import { printTree, type TsxTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { PlacedFrame, PlacedStretch } from '../core/timeline-rpc.ts';
import type { ElementParams } from '../core/params.ts';
import { tsxBoxesAt, tsxProps } from '../ops/tsx-compile.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Group id="card">
      <Rect id="plate" start={1} duration={2} w={200} h={100} x={[{ at: 0, value: 200 }, { at: 1, value: 600 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Video id="clip" src="media/a.mp4" offset={2} start={0.5} duration={3} />
  </Composition>
);
`;

const ok = (r: ReturnType<typeof timeEdit>): TsxTree => {
  assert.ok(r.ok, r.ok ? '' : r.why);
  return r.tree;
};
const el = (t: TsxTree, name: string) => {
  const f = findElement(t, name);
  assert.ok(!('why' in f));
  return f;
};
const win = (t: TsxTree, name: string) => windowOf(t, el(t, name).path) as { start: number; end: number };
const stops = (t: TsxTree, name: string, attr: string) => {
  const v = valueOf(el(t, name).el.attrs[attr]!, 30);
  assert.equal(v.kind, 'keys');
  return v.kind === 'keys' ? v.stops.map((s) => [s.at, s.value]) : [];
};

test('a move changes where an element starts, and its keyframes go with it', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'move', elements: ['card'], by: 0.5 }));
  assert.deepEqual(win(t, 'card'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.deepEqual(win(t, 'plate'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.deepEqual(stops(t, 'plate', 'x'), stops(parseTsx(SOURCE), 'plate', 'x'));
  const r = timeEdit(parseTsx(SOURCE), { edit: 'move', elements: ['card'], by: -2 });
  assert.ok(!r.ok && /before the composition/.test(r.why));
});

test('a folder moves what it holds by what it is moved, wherever what it holds starts, and one undo restores the file', async () => {
  for (const first of [0, 1]) {
    const src = `export default <Composition id="film" width={640} height={480} fps={30} duration={6}>
    <Group id="folder">
      <Rect id="a" start={${first}} duration={1} w={40} h={20} x={[{ at: 0, value: 0 }, { at: 1, value: 100 }]} />
      <Group id="inner">
        <Rect id="b" start={${first + 1}} duration={1} w={40} h={20} />
      </Group>
    </Group>
  </Composition>`;
    const dir = tmpProject(),
      rel = 'compositions/film.tsx',
      file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, src);
    const ctx = createContext(dir);
    const was = parseTsx(src);
    await registry.run('move_elements', { composition: 'film', elements: ['folder'], by: 60 }, ctx);
    const t = parseTsx(fs.readFileSync(file, 'utf8'));
    for (const id of ['folder', 'a', 'inner', 'b']) assert.equal(win(t, id).start, win(was, id).start + 2, `${id}, first at ${first} s`);
    assert.deepEqual(stops(t, 'a', 'x'), stops(was, 'a', 'x'), 'keyframes go with what holds them');
    await registry.run('undo', {}, ctx);
    assert.equal(fs.readFileSync(file, 'utf8'), src);
  }
});

const FOLDER = `export default (
  <Composition id="film" width={640} height={480} fps={30} duration={6}>
    <Group id="folder" locked={false}>
      <Rect id="early" start={1} duration={1} w={9} h={9} />
      <Group id="inner">
        <Rect id="long" start={1} duration={4} w={9} h={9} x={[{ at: 0, value: 0 }, { at: 4, value: 400 }]} />
      </Group>
      <Rect id="late" start={3} duration={2} w={9} h={9} />
    </Group>
  </Composition>
);
`;

test('a folder is trimmed at the layers on its edge: in, all that reach past it; out, those that are at it', () => {
  const spans = (e: Parameters<typeof timeEdit>[1]) => {
    const t = ok(timeEdit(parseTsx(FOLDER), e));
    assert.deepEqual(Object.keys(el(t, 'folder').el.attrs), ['locked'], 'a folder has no time');
    return ['folder', 'early', 'long', 'late'].map((id) => [win(t, id).start, win(t, id).end]);
  };
  const trim = (edge: 'head' | 'tail', by: number) => spans({ edit: 'trim', elements: ['folder'], edge, by });
  assert.deepEqual(trim('tail', -1), [
    [1, 4],
    [1, 2],
    [1, 4],
    [3, 4],
  ]);
  assert.deepEqual(trim('tail', 0.5), [
    [1, 5.5],
    [1, 2],
    [1, 5.5],
    [3, 5.5],
  ]);
  assert.deepEqual(trim('head', 0.5), [
    [1.5, 5],
    [1.5, 2],
    [1.5, 5],
    [3, 5],
  ]);
  assert.deepEqual(trim('head', -0.5), [
    [0.5, 5],
    [0.5, 2],
    [0.5, 5],
    [3, 5],
  ]);
  const gone = timeEdit(parseTsx(FOLDER), { edit: 'trim', elements: ['folder'], edge: 'tail', by: -2.5 });
  assert.ok(!gone.ok && /`late` would last less than a frame/.test(gone.why));
});

test('a folder cut in two holds on each side what is there, and cuts what is on both', () => {
  const t = ok(timeEdit(parseTsx(FOLDER), { edit: 'split', element: 'folder', at: 2.5 }));
  const held = (name: string) => el(t, name).el.children.map((c) => [c.id, c.children.map((x) => x.id)]);
  assert.deepEqual(held('folder'), [
    ['early', []],
    ['inner', ['long']],
  ]);
  assert.deepEqual(held('folder-2'), [
    ['inner', ['long']],
    ['late', []],
  ]);
  assert.deepEqual(
    [win(t, 'folder'), win(t, 'folder-2')].map((w) => [w.start, w.end]),
    [
      [1, 2.5],
      [2.5, 5],
    ],
  );
  assert.deepEqual(win(t, 'film/folder-2/inner/long'), { start: 2.5, end: 5, parentStart: 0 });
  assert.equal(el(t, 'folder-2').el.attrs.locked, '{false}');
});

test('a head trim keeps what is on screen at its time; a tail trim changes the length', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 }));
  assert.deepEqual(win(t, 'clip'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.equal(el(t, 'clip').el.attrs.offset, '{3}', 'the clip shows from a second further in');
  // plate starts later, its keyframes earlier on its own clock, so they stay at their times
  const k = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['film/card/plate'], edge: 'head', by: 0.5 }));
  assert.deepEqual(win(k, 'plate'), { start: 1.5, end: 3, parentStart: 0 });
  assert.deepEqual(stops(k, 'plate', 'x'), [
    [-0.5, 200],
    [0.5, 600],
    [1.5, 1000],
  ]);
  const tail = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['card'], edge: 'tail', by: -1 }));
  assert.deepEqual(win(tail, 'card'), { start: 1, end: 2, parentStart: 0 });
  const r = timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['card'], edge: 'tail', by: -2 });
  assert.ok(!r.ok && /less than a frame/.test(r.why));
});

test('a cut makes two elements that play as the one did', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'clip', at: 1.5 }));
  assert.deepEqual(
    t.root[0]!.children.map((c) => c.id),
    ['card', 'clip', 'clip-2'],
  );
  assert.deepEqual(win(t, 'clip'), { start: 0.5, end: 1.5, parentStart: 0 });
  assert.deepEqual(win(t, 'clip-2'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.equal(el(t, 'clip-2').el.attrs.offset, '{3}');
  const k = ok(timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'card', at: 2 }));
  // what the second half holds plays on from where it was cut
  assert.deepEqual(win(k, 'film/card-2/plate'), { start: 2, end: 3, parentStart: 0 });
  assert.deepEqual(stops(k, 'film/card-2/plate', 'x'), [
    [0, 600],
    [1, 1000],
  ]);
  for (const at of [0.5, 3.5, 3.49]) assert.ok(!timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'clip', at }).ok, `at ${at}`);
});

test('keyframes moved, eased and removed; a collision is refused and deleting all restores local zero', () => {
  const src = parseTsx(SOURCE);
  const moved = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [1], move: 0.25 }));
  assert.deepEqual(stops(moved, 'plate', 'x'), [
    [0, 200],
    [1.25, 600],
    [2, 1000],
  ]);
  const eased = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [1, 2], ease: [0.2, 0, 0, 1] }));
  assert.match(el(eased, 'plate').el.attrs.x!, /value: 600, ease: \[0\.2, 0, 0, 1\]\}, \{at: 2, value: 1000, ease: \[0\.2, 0, 0, 1\]/);
  const removed = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [0, 2], remove: true }));
  assert.deepEqual(stops(removed, 'plate', 'x'), [[1, 600]]);
  const cleared = ok(timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', at: [0, 1, 2], remove: true }));
  assert.equal(el(cleared, 'plate').el.attrs.x, '{200}');
  for (const bad of [
    { at: [1], move: 1 },
    { at: [0.5], remove: true },
    { at: [1], move: 1, remove: true },
  ])
    assert.ok(!timeEdit(src, { edit: 'keys', element: 'plate', attr: 'x', ...bad }).ok, JSON.stringify(bad));
  assert.ok(!timeEdit(src, { edit: 'keys', element: 'plate', attr: 'y', at: [0], remove: true }).ok);
});

test('the timeline operations change a TSX composition and answer as on any other', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx);
  assert.deepEqual(await run('move_elements', { elements: ['card'], by: 15 }), { elements: [{ element: 'card', start: 1.5, end: 3.5 }] });
  assert.deepEqual(await run('trim_elements', { elements: ['clip'], edge: 'tail', to: 3 }), { elements: [{ element: 'clip', start: 0.5, end: 3, in: 2 }] });
  assert.deepEqual(await run('split_element', { element: 'clip', at: '30f' }), {
    elements: [
      { element: 'clip', start: 0.5, end: 1, in: 2 },
      { element: 'clip-2', start: 1, end: 3, in: 2.5 },
    ],
    added: 'clip-2',
  });
  assert.deepEqual(await run('move_keyframes', { keys: [{ element: 'plate', value: 'x', t: 2 }], by: 3 }), { keys: 1 });
  assert.deepEqual(await run('ease_keyframes', { keys: [{ element: 'plate', value: 'x', t: 1 }], ease: 'linear' }), { keys: 1 });
  assert.deepEqual(await run('delete_keyframes', { keys: [{ element: 'plate', value: 'x', t: 0 }] }), { keys: 1 });
  assert.deepEqual(await run('delete_elements', { elements: ['clip-2'] }), { elements: ['clip-2'] });
  const after = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(stops(after, 'plate', 'x'), [
    [1, 600],
    [2.1, 1000],
  ]);
  assert.equal(after.root[0]!.children.map((c) => c.id).join(), 'card,clip');
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(run('move_elements', { elements: ['clip'], by: 30, track: 'v1' }), /track compositions/);
  await assert.rejects(run('trim_elements', { elements: ['clip'], edge: 'tail', by: -60 }), /less than a frame/);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refusal writes nothing');
  // each change is one step of the history: undo puts the element back
  await registry.run('undo', {}, ctx);
  assert.equal(
    parseTsx(fs.readFileSync(file, 'utf8'))
      .root[0]!.children.map((c) => c.id)
      .join(),
    'card,clip,clip-2',
  );
});

test('the stage previews each timeline edit without writing, then one operation produces the same tree and one undo restores it', async () => {
  for (const [action, op, args] of [
    [{ edit: 'move', elements: ['card'], by: 15 }, 'move_elements', { elements: ['card'], by: 15 }],
    [{ edit: 'trim', elements: ['clip'], edge: 'head', by: 15 }, 'trim_elements', { elements: ['clip'], edge: 'head', by: '15f' }],
    [{ edit: 'trim', elements: ['clip'], edge: 'tail', by: -15 }, 'trim_elements', { elements: ['clip'], edge: 'tail', by: '-15f' }],
    [{ edit: 'slip', elements: ['clip'], by: 15 }, 'slip_elements', { elements: ['clip'], by: 15 }],
  ] as const) {
    const dir = tmpProject(),
      rel = 'compositions/film.tsx',
      file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, SOURCE);
    const ctx = createContext(dir);
    const held = tsxPreview(dir, rel, parseTsx, { $timeline: action });
    assert.ok('entry' in held);
    const shown = parseTsx(held.files[held.entry]!);
    assert.notDeepEqual(shown.root, parseTsx(SOURCE).root);
    assert.equal(fs.readFileSync(file, 'utf8'), SOURCE);
    await registry.run(op, { composition: 'film', ...args }, ctx);
    assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')).root, shown.root);
    await registry.run('undo', {}, ctx);
    assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')).root, parseTsx(SOURCE).root);
  }
});

test('Alt-drag keeps the originals, previews both copies, and refuses a collision without changing the file', async () => {
  const dir = tmpProject(),
    rel = 'compositions/film.tsx',
    file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const held = tsxPreview(dir, rel, parseTsx, {
    plate: {
      x: {
        key: [
          { at: 0, to: 0.5, copy: true },
          { at: 1, to: 1.5, copy: true },
        ],
        still: 333,
      },
    },
  });
  assert.ok('entry' in held);
  const shown = stops(parseTsx(held.files[held.entry]!), 'plate', 'x');
  assert.deepEqual(shown, [
    [0, 200],
    [0.5, 200],
    [1, 600],
    [1.5, 600],
    [2, 1000],
  ]);
  assert.equal(fs.readFileSync(file, 'utf8'), SOURCE);
  const copy = (by: number) =>
    registry.run('move_keyframes', { composition: 'film', keys: [0, 1].map((t) => ({ element: 'plate', value: 'x', t })), by, copy: true }, ctx);
  await assert.rejects(copy(30), /same time/);
  assert.equal(fs.readFileSync(file, 'utf8'), SOURCE);
  await copy(15);
  assert.deepEqual(stops(parseTsx(fs.readFileSync(file, 'utf8')), 'plate', 'x'), shown);
  await registry.run('undo', {}, ctx);
  assert.deepEqual(stops(parseTsx(fs.readFileSync(file, 'utf8')), 'plate', 'x'), [
    [0, 200],
    [1, 600],
    [2, 1000],
  ]);
});

test('split divides a layer and its nodes at the playhead, including exact keys and holds', async () => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const source = `export default (
    <Composition id="film" width={1280} height={720} duration={6} fps={30}>
      <Layer id="card" start={1} duration={4} x={[{at:0,value:1},{at:1,value:2},{at:2,value:10},{at:3,value:20}]}>
        <Rect id="r" w={[{at:1,value:20},{at:3,value:60}]} h={[{at:0,value:50},{at:3,value:90,ease:'hold'}]} />
        <Draw id="draw" in={[ref("r")]} /><Output id="out" in={ref("draw")} />
      </Layer>
      <Rect id="top" w={40} h={40} />
    </Composition>);`;
  fs.writeFileSync(file, source);
  const ctx = createContext(dir);
  await registry.run('split_element', { composition: 'film', element: 'card', at: '90f' }, ctx);
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    tree.root[0]!.children.map((c) => c.id),
    ['card', 'card-2', 'top'],
  );
  assert.deepEqual(stops(tree, 'card', 'x'), [
    [0, 1],
    [1, 2],
    [2, 10],
  ]);
  assert.deepEqual(stops(tree, 'card-2', 'x'), [
    [0, 10],
    [1, 20],
  ]);
  assert.deepEqual(stops(tree, 'film/card/r', 'w'), [
    [1, 20],
    [2, 40],
  ]);
  assert.deepEqual(stops(tree, 'film/card-2/r', 'w'), [
    [0, 40],
    [1, 60],
  ]);
  assert.deepEqual(stops(tree, 'film/card-2/r', 'h'), [
    [0, 50],
    [1, 90],
  ]);
  assert.match(el(tree, 'film/card-2/r').el.attrs.h!, /hold/);
  await registry.run('undo', {}, ctx);
  assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')), parseTsx(source));
});

test('a split keeps vector paths, spring parameters and the layer clock on the second half', async () => {
  const tree = parseTsx(`export default (
    <Composition id="film" width={640} height={480} duration={5} fps={30}>
      <Rect id="shape" start={1} position={[{at:0,value:[30,40]},{at:2,value:[50,60]}]}
        w={[{at:0,value:10},{at:2,value:30,spring:{bounce:0.2,duration:1}}]} h={40}/>
    </Composition>);`);
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, printTree(tree));
  await registry.run('split_element', { composition: 'film', element: 'shape', at: 2.5 }, createContext(dir));
  const next = parseTsx(fs.readFileSync(file, 'utf8'));
  const attrs = el(next, 'shape-2').el.attrs;
  assert.deepEqual(literalKeys(attrs.position!, 30), [
    { at: -1.5, value: [30, 40] },
    { at: 0.5, value: [50, 60] },
  ]);
  assert.deepEqual(literalKeys(attrs.w!, 30), [
    { at: -1.5, value: 10 },
    { at: 0.5, value: 30, spring: { bounce: 0.2, duration: 1 } },
  ]);
});

test('splitting a frame after a nonzero start keeps the exact boundary and one key per instant', () => {
  const tree = parseTsx(`export default <Composition id="film" width={640} height={480} duration={2} fps={30}>
    <Rect id="bar" start={0.6} x={[{at:0,value:1},{at:0.1,value:4},{at:0.4,value:20}]} w={20} h={40}/>
  </Composition>`);
  const next = ok(timeEdit(tree, { edit: 'split', element: 'bar', at: 21 / 30 }));
  assert.deepEqual(stops(next, 'bar-2', 'x'), [
    [0, 4],
    [0.3, 20],
  ]);
  const frame = ok(timeEdit(tree, { edit: 'split', element: 'bar', at: 20 / 30 }));
  assert.equal(win(frame, 'bar-2').start, 20 / 30);
});

test('the TSX evaluator draws the same motion before, at and after a split inside an ease', async () => {
  const dir = tmpProject();
  const rel = 'compositions/film.tsx';
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, rel),
    `export default <Composition id="film" width={640} height={480} duration={4} fps={30}>
    <Rect id="bar" start={1} duration={2}
      x={[{at:0,value:0},{at:2,value:160,ease:[0.4,0,0.2,1]}]}
      y={[{at:0,value:10},{at:2,value:40,ease:'out'}]}
      w={[{at:0,value:10},{at:2,value:80,ease:'inOutSine'}]}
      h={[{at:0,value:10},{at:2,value:40,spring:{bounce:0.2,duration:1}}]}/>
    </Composition>`,
  );
  const sample = async (id: string, f: number) => {
    const props = await tsxProps(dir, rel, id, f / 30);
    assert.ok(Array.isArray(props), JSON.stringify(props));
    return ['x', 'y', 'w', 'h'].map((name) => {
      const value = props.find((p) => p.name === name)?.value;
      assert.ok(typeof value === 'number');
      return value;
    });
  };
  const frames = [30, 31, 40, 46, 47, 48, 60, 80, 89];
  const before = await Promise.all(frames.map((f) => sample('bar', f)));
  await registry.run('split_element', { composition: 'film', element: 'bar', at: '47f' }, createContext(dir));
  for (const [i, f] of frames.entries()) {
    const after = await sample(f < 47 ? 'bar' : 'bar-2', f);
    for (const [k, value] of after.entries()) assert.ok(Math.abs(value - before[i]![k]!) < 0.002, `frame ${f}: ${after} vs ${before[i]}`);
  }
});

test('splitting the layers fixture keeps expression clocks, repeat indices, text and keyed values', async () => {
  const dir = tmpProject();
  const rel = 'compositions/layers.tsx';
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fixture = fs
    .readFileSync('engine/fixture/source/layers.tsx', 'utf8')
    .replace('14 + i * 4', '14 + i * 4 + t')
    .replace('x={420}', 'x={{keys:[{at:0,value:420},{at:2,value:520}],expr:(value,t)=>value + t * 3}}');
  fs.writeFileSync(file, fixture);
  const ctx = createContext(dir);
  const read = async (id: string, attr: string) => {
    const values = await tsxProps(dir, rel, id, 1.5);
    assert.ok(Array.isArray(values), id + JSON.stringify(values));
    const n = values.find((p) => p.name === attr)?.value;
    assert.ok(typeof n === 'number', id + '.' + attr + JSON.stringify(values));
    return n;
  };
  assert.equal(await read('badge', 'rotate'), 30);
  assert.equal(await read('badge', 'x'), 499.5);
  for (const element of ['badge', 'title', 'dots']) await registry.run('split_element', { composition: 'layers', element, at: 1 }, ctx);
  assert.equal(await read('badge-2', 'rotate'), 30);
  assert.equal(await read('badge-2', 'x'), 499.5);
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  const node = (id: string) => el(tree, 'layers/' + id).el.attrs;
  assert.equal(node('title-2/words').text, '"Layers and nodes"');
  assert.match(node('title-2/title-glow').radius!, /4 \+ \(t \+ 1\) \* 6/);
  assert.match(node('dots-2/dot').w!, /\(t, i\) => 14 \+ i \* 4 \+ \(t \+ 1\)/);
  assert.equal(node('dots-2/dot').h, node('dots/dot').h);
  assert.equal(await read('title-2/title-glow', 'blur'), 13);
});

test('a split refuses a keyframe lookup it cannot retime before writing either part', async () => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const source = `export default <Composition id="film" width={640} height={480} duration={3} fps={30}>
    <Rect id="bar" w={40} h={20} x={{keys:[{at:0,value:10},{at:1,value:50}],expr:(value,t)=>value-valueAt(t-0.5)}} />
  </Composition>`;
  fs.writeFileSync(file, source);
  await assert.rejects(registry.run('split_element', { composition: 'film', element: 'bar', at: 1 }, createContext(dir)), /valueAt/);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
});

function splitFixture(x: string, glow = true) {
  const rel = 'compositions/layers.tsx';
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, rel),
    `export default <Composition id="layers" width={1280} height={720} fps={30} duration={3}>
    <Layer id="card" x={${x}} y={120}>
      <Rect id="r" w={[{at:0,value:40},{at:2,value:240}]} h={30} fill="#ffddee" />
      <Draw id="draw" in={[ref("r")]} />
      ${glow ? '<Glow id="glow" in={ref("draw")} radius={(t)=>4 + t * 6} />' : ''}
      <Output id="out" in={ref("${glow ? 'glow' : 'draw'}")} />
    </Layer>
  </Composition>`,
  );
  const ctx = createContext(dir);
  const split = (at: string) => registry.run('split_element', { composition: 'layers', element: 'card', at }, ctx);
  const box = async (frame: number) => {
    const res = await tsxBoxesAt(dir, rel, [frame / 30]);
    assert.ok('frames' in res);
    const matches = res.frames[0]!.filter((b) => b.id === 'r');
    assert.equal(matches.length, 1);
    return matches[0]!;
  };
  return { ctx, split, box, dir, rel };
}
test('the second child’s current width agrees with the frame while both halves exist', async () => {
  const { ctx, split, box } = splitFixture('100');
  await split('30f');
  const actual = await box(45);
  assert.equal(actual.w, 190);
  const params = (await registry.run('element_params', { composition: 'layers', element: 'card-2/r', t: 0.5 }, ctx)) as ElementParams;
  assert.equal(params.now!.w, actual.w);
});
test('a split at frame 1 preserves the exact frame of an expression jump', async () => {
  const { split, box } = splitFixture('(t)=>t<1?100:500');
  const before = await box(30);
  await split('1f');
  const after = await box(30);
  assert.equal(after.matrix[4]! + after.w / 2, before.matrix[4]! + before.w / 2);
});
test('a split refuses wiggle because the expression reads time implicitly', async () => {
  const { split, box } = splitFixture('(t)=>300+wiggle(2,100,42)');
  const before = await box(84);
  await assert.rejects(split('30f'), /wiggle/);
  assert.deepEqual(await box(84), before);
});
for (const glow of [false, true])
  test(`overlapping layers each have one box for the same node id (glow=${glow})`, async () => {
    const { ctx, dir, rel } = splitFixture('100', glow);
    await registry.run('paste_elements', { composition: 'layers', elements: ['card'], at: 1 }, ctx);
    const result = await tsxBoxesAt(dir, rel, [1.5]);
    assert.ok('frames' in result);
    assert.deepEqual(
      result.frames[0]!.filter((b) => b.id === 'r').map((b) => b.w),
      [190, 90],
    );
    const frame = (await registry.run('elements_at', { composition: 'layers', t: 1.5 }, ctx)) as PlacedFrame;
    assert.deepEqual(
      frame.elements.filter((e) => e.element === 'r').map((e) => [e.in, e.box.w]),
      [
        ['card', 190],
        ['card-2', 90],
      ],
    );
    await registry.run('group_elements', { composition: 'layers', elements: ['card', 'card-2'], name: 'g' }, ctx);
    const at = (await registry.run('timeline', { composition: 'layers', t: 1.5 }, ctx)) as PlacedFrame;
    assert.deepEqual(
      at.elements.filter((e) => e.element === 'r').map((e) => [e.in, e.box.w]),
      [
        ['card', 190],
        ['card-2', 90],
      ],
    );
    const span = (await registry.run('timeline', { composition: 'layers', t: 1.2, to: 1.8 }, ctx)) as PlacedStretch;
    assert.deepEqual(
      span.elements.filter((e) => e.element === 'r').map((e) => e.in),
      ['card', 'card-2'],
    );
  });

test('a child on its group’s clock keeps the expression time after a split', async () => {
  const dir = tmpProject(),
    rel = 'compositions/film.tsx';
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, rel),
    `export default <Composition id="film" width={640} height={480} duration={3} fps={30}>
    <Group id="card"><Rect id="child" w={40} h={20} x={(t)=>t*20}/></Group>
  </Composition>`,
  );
  const ctx = createContext(dir);
  const read = async () => {
    const got = await tsxBoxesAt(dir, rel, [1.5]);
    assert.ok('frames' in got);
    return got.frames[0]!.find((b) => b.id === 'child')!.matrix;
  };
  const before = await read();
  await registry.run('split_element', { composition: 'film', element: 'card', at: 1 }, ctx);
  assert.deepEqual(await read(), before);
});

for (const effects of ['plain', 'glow', 'shadow', 'both', 'displace', 'grade, displace']) {
  test(`nested copies keep one editable box per node path (${effects})`, async () => {
    const dir = tmpProject(),
      rel = 'compositions/film.tsx';
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    const shadow = effects === 'shadow' || effects === 'both';
    const glow = effects === 'glow' || effects === 'both';
    const displace = effects.includes('displace');
    const grade = effects.startsWith('grade');
    // what a Displace moves is listed in it
    const owner = (layer: string, path: string) => (displace ? `${path}/move` : layer);
    const layer = (id: string, start: number) => `<Layer id="${id}" start={${start}} duration={3}>
      <Rect id="r" w={[{at:0,value:40},{at:2,value:240}]} x={(t)=>100+50*t} h={40} y={100} fill="#ffddee"/>
      <Draw id="draw" in={[ref("r")]} />
      ${shadow ? '<Shadow id="shade" in={ref("draw")} x={70} y={40} blur={6}/>' : ''}
      ${glow ? '<Glow id="glow" in={ref("' + (shadow ? 'shade' : 'draw') + '")} radius={4}/>' : ''}
      ${displace ? '<Group id="map"><Rect id="fill" x={100} y={100} w={400} h={400} fill="#c08040"/></Group>' : ''}
      ${grade ? '<Grade id="grade" in={ref("draw")} saturation={0.5}/>' : ''}
      ${displace ? `<Displace id="move" in={ref("${grade ? 'grade' : 'draw'}")} map={ref("map")} x={8} y={8}/>` : ''}
      <Output id="out" in={ref("${displace ? 'move' : glow ? 'glow' : shadow ? 'shade' : 'draw'}")} />
    </Layer>`;
    fs.writeFileSync(
      path.join(dir, rel),
      `export default <Composition id="film" width={640} height={480} duration={6} fps={30}>
      <Group id="g">${layer('card', 0)}${layer('card-2', 1)}</Group>
    </Composition>`,
    );
    const ctx = createContext(dir);
    const read = async () => {
      const frame = (await registry.run('elements_at', { composition: 'film', t: 1.5 }, ctx)) as PlacedFrame;
      assert.ok(frame.elements.every((e) => !e.element.endsWith(':picture')));
      const whole = (await registry.run('timeline', { composition: 'film' }, ctx)) as unknown;
      assert.doesNotMatch(JSON.stringify(whole), /:picture/);
      return frame.elements.filter((e) => e.element === 'r').map(({ in: owner, box: { x, y, w } }) => [owner, x, y, w]);
    };
    assert.deepEqual(await read(), [
      [owner('card', 'g/card'), 80, 80, 190],
      [owner('card-2', 'g/card-2'), 80, 80, 90],
    ]);
    await registry.run('paste_elements', { composition: 'film', elements: ['g'], at: 1 }, ctx);
    assert.deepEqual(await read(), [
      [owner('g/card', 'g/card'), 80, 80, 190],
      [owner('g/card-2', 'g/card-2'), 80, 80, 90],
      [owner('g-2/card', 'g-2/card'), 80, 80, 90],
    ]);
    const params = (await registry.run('element_params', { composition: 'film', element: 'g-2/card/r', t: 0.5 }, ctx)) as ElementParams;
    assert.equal(params.now!.w, 90);
  });
}

test('ordinary groups named like effect wrappers keep their children and timeline ownership', async () => {
  const dir = tmpProject(),
    rel = 'compositions/film.tsx';
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, rel),
    `export default <Composition id="film" width={640} height={480} duration={3} fps={30}>
    <Group id="a:shape"><Rect id="r" x={50} y={50} w={40} h={40} /></Group>
    <Group id="b:picture"><Rect id="s" x={100} y={100} w={30} h={30} /></Group>
  </Composition>`,
  );
  const ctx = createContext(dir);
  const frame = (await registry.run('elements_at', { composition: 'film', t: 1 }, ctx)) as PlacedFrame;
  assert.deepEqual(
    frame.elements.filter((e) => ['r', 's'].includes(e.element)).map((e) => [e.element, e.in, e.box.w]),
    [
      ['r', 'a:shape', 40],
      ['s', 'b:picture', 30],
    ],
  );
});

test('a Noise is the engine’s own: trimming and splitting it writes no offset, and the film still compiles', async () => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `export default (
    <Composition id="film" width={320} height={180} duration={6} fps={30}>
      <Noise id="grain" w={320} h={180} start={1} duration={4} type="grain" />
    </Composition>);`,
  );
  const ctx = createContext(dir);
  await registry.run('trim_elements', { composition: 'film', elements: ['grain'], edge: 'head', by: 1 }, ctx);
  await registry.run('split_element', { composition: 'film', element: 'grain', at: 3 }, ctx);
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  for (const el of tree.root[0]!.children) assert.equal(el.attrs.offset, undefined, el.id);
  assert.deepEqual(
    tree.root[0]!.children.map((c) => c.id),
    ['grain', 'grain-2'],
  );
});

test('a Noise keys only what the engine keys: its type, colour, seed, resolution, speed and rate are one value each', async () => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `export default (
    <Composition id="film" width={320} height={180} duration={6} fps={30}>
      <Noise id="n" w={320} h={180} seed={2} resolution={0.5} speed={1} rate={12} contrast={1} />
    </Composition>);`,
  );
  const ctx = createContext(dir);
  const key = (name: string, value: number | string) => registry.run('set_param', { composition: 'film', element: 'n', name, value, t: 1 }, ctx);
  const before = fs.readFileSync(file, 'utf8');
  for (const [name, value] of [
    ['seed', 3],
    ['resolution', 1],
    ['speed', 2],
    ['rate', 24],
    ['color', 'rgb'],
    ['type', 'cells'],
  ] as const)
    await assert.rejects(key(name, value), /cannot be keyframed/, name);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  await key('contrast', 2);
  assert.match(fs.readFileSync(file, 'utf8'), /contrast=\{\[/);
});
