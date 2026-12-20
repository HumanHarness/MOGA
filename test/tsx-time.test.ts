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
import { splitStops, timeEdit, windowOf } from '../core/tsx-time.ts';
import { bezier, spring } from '../core/core.ts';
import { findElement } from '../core/tsx-attr.ts';
import { valueOf, type Stop } from '../core/tsx-values.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 1, value: 600 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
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
  const v = valueOf(el(t, name).el.attrs[attr]!);
  assert.equal(v.kind, 'keys');
  return v.kind === 'keys' ? v.stops.map((s) => [s.at, s.value]) : [];
};

test('a move changes where an element starts, and its keyframes go with it', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'move', elements: ['card'], by: 0.5 }));
  assert.deepEqual(win(t, 'card'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.deepEqual(win(t, 'plate'), { start: 1.5, end: 3.5, parentStart: 1.5 });
  assert.deepEqual(stops(t, 'plate', 'x'), stops(parseTsx(SOURCE), 'plate', 'x'));
  const r = timeEdit(parseTsx(SOURCE), { edit: 'move', elements: ['card'], by: -2 });
  assert.ok(!r.ok && /before the composition/.test(r.why));
});

test('a head trim keeps what is on screen at its time; a tail trim changes the length', () => {
  const t = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 }));
  assert.deepEqual(win(t, 'clip'), { start: 1.5, end: 3.5, parentStart: 0 });
  assert.equal(el(t, 'clip').el.attrs.offset, '{3}', 'the clip shows from a second further in');
  // plate starts later, its keyframes earlier on its own clock, so they stay at their times
  const k = ok(timeEdit(parseTsx(SOURCE), { edit: 'trim', elements: ['film/card/plate'], edge: 'head', by: 0.5 }));
  assert.equal(el(k, 'plate').el.attrs.start, '{0.5}');
  assert.deepEqual(win(k, 'plate'), { start: 1.5, end: 3, parentStart: 1 });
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
  // keyframe exactly at the split boundary (local 1s): first half ends there, second half starts at local 0
  assert.equal(el(k, 'film/card-2/plate').el.attrs.start, undefined);
  assert.deepEqual(stops(k, 'film/card/plate', 'x'), [
    [0, 200],
    [1, 600],
  ]);
  assert.deepEqual(stops(k, 'film/card-2/plate', 'x'), [
    [0, 600],
    [1, 1000],
  ]);
  for (const at of [0.5, 3.5, 3.49]) assert.ok(!timeEdit(parseTsx(SOURCE), { edit: 'split', element: 'clip', at }).ok, `at ${at}`);
});

test('splitStops handles all 7 keyframe cases accurately (numeric, bezier, spring, hold, color, discrete)', () => {
  // Case 1 & 2 & 3: keyframes strictly before, strictly after, and exactly at cut
  const exact = splitStops(
    [
      { at: 0, value: 0 },
      { at: 1, value: 50, ease: 'out' },
      { at: 3, value: 200, ease: 'in' },
    ],
    1,
  );
  assert.deepEqual(exact.head, [
    { at: 0, value: 0 },
    { at: 1, value: 50, ease: 'out' },
  ]);
  assert.deepEqual(exact.tail, [
    { at: 0, value: 50 },
    { at: 2, value: 200, ease: 'in' },
  ]);

  // Case 4a: linear curve crossing cut
  const lin = splitStops(
    [
      { at: 0, value: 100 },
      { at: 4, value: 500, ease: 'linear' },
    ],
    1,
  );
  assert.deepEqual(lin.head, [
    { at: 0, value: 100 },
    { at: 1, value: 200, ease: 'linear' },
  ]);
  assert.deepEqual(lin.tail, [
    { at: 0, value: 200 },
    { at: 3, value: 500, ease: 'linear' },
  ]);

  // Case 4b: cubic bezier crossing cut preserves exact motion on every frame of both halves
  const bEase: [number, number, number, number] = [0.4, 0, 0.2, 1];
  const bez = splitStops(
    [
      { at: 0, value: 10 },
      { at: 4, value: 110, ease: bEase },
    ],
    1.5,
  );
  assert.equal(bez.head.length, 2);
  assert.equal(bez.tail.length, 2);
  assert.equal(bez.head[1]!.at, 1.5);
  assert.equal(bez.tail[0]!.at, 0);
  assert.equal(bez.head[1]!.value, bez.tail[0]!.value);
  const leftBez = bez.head[1]!.ease as [number, number, number, number];
  const rightBez = bez.tail[1]!.ease as [number, number, number, number];
  const mid = bez.head[1]!.value as number;
  for (let t = 0; t <= 4; t += 0.25) {
    const orig = 10 + 100 * bezier(t / 4, bEase);
    const after = t <= 1.5 ? 10 + (mid - 10) * bezier(t / 1.5, leftBez) : mid + (110 - mid) * bezier((t - 1.5) / 2.5, rightBez);
    assert.ok(Math.abs(orig - after) < 1e-3, `bezier drift at t=${t}: ${orig} vs ${after}`);
  }

  // Case 4c: M3E easing token crossing cut splits via exact bezier
  const tok = splitStops(
    [
      { at: 0, value: 0 },
      { at: 2, value: 100, ease: '{md.sys.motion.easing.emphasized}' },
    ],
    1,
  );
  assert.ok(Array.isArray(tok.head[1]!.ease));
  assert.ok(Array.isArray(tok.tail[1]!.ease));
  assert.equal(tok.head[1]!.value, tok.tail[0]!.value);
  const expectedEmph = 100 * bezier(0.5, [0.2, 0, 0, 1]);
  assert.ok(Math.abs((tok.head[1]!.value as number) - expectedEmph) < 1e-4);

  // Case 4d: spring token crossing cut evaluates spring at elapsed time with zero jump
  const sp = splitStops(
    [
      { at: 0, value: 0 },
      { at: 2, value: 100, ease: '{md.sys.motion.spring.standard.spatial.default}' },
    ],
    0.5,
  );
  const expectedSpring = 100 * spring(0.5, 700, 0.9);
  assert.ok(Math.abs((sp.head[1]!.value as number) - expectedSpring) < 1e-4);
  assert.equal(sp.head[1]!.value, sp.tail[0]!.value);

  // Case 4e: hold crossing cut holds previous value on both halves until the later keyframe
  const hold = splitStops(
    [
      { at: 0, value: 10 },
      { at: 3, value: 90, ease: 'hold' },
    ],
    1,
  );
  assert.deepEqual(hold.head, [
    { at: 0, value: 10 },
    { at: 1, value: 10, ease: 'hold' },
  ]);
  assert.deepEqual(hold.tail, [
    { at: 0, value: 10 },
    { at: 2, value: 90, ease: 'hold' },
  ]);

  // Case 5: all keyframes strictly before cut -> second half holds final value at local 0
  const allBefore = splitStops(
    [
      { at: 0, value: 10 },
      { at: 1, value: 80 },
    ],
    2,
  );
  assert.deepEqual(allBefore.head, [
    { at: 0, value: 10 },
    { at: 1, value: 80 },
  ]);
  assert.deepEqual(allBefore.tail, [{ at: 0, value: 80 }]);

  // Case 6: all keyframes strictly after cut -> first half holds first value, second keeps rebased stops
  const allAfter = splitStops(
    [
      { at: 2, value: 50 },
      { at: 3, value: 100, ease: 'out' },
    ],
    1,
  );
  assert.deepEqual(allAfter.head, [{ at: 0, value: 50 }]);
  assert.deepEqual(allAfter.tail, [
    { at: 1, value: 50 },
    { at: 2, value: 100, ease: 'out' },
  ]);

  // Case 7a: color keyframes crossing cut (hex and rgba)
  const hexColor = splitStops(
    [
      { at: 0, value: '#ff0000' },
      { at: 2, value: '#0000ff' },
    ],
    1,
  );
  assert.equal(hexColor.head[1]!.value, '#800080');
  assert.equal(hexColor.tail[0]!.value, '#800080');

  const rgbaColor = splitStops(
    [
      { at: 0, value: 'rgba(255, 0, 0, 1)' },
      { at: 2, value: 'rgba(0, 0, 255, 0)' },
    ],
    1,
  );
  assert.equal(rgbaColor.head[1]!.value, 'rgba(255, 0, 0, 0.5)');
  assert.equal(rgbaColor.tail[0]!.value, 'rgba(255, 0, 0, 0.5)');

  // Case 7b: discrete text and boolean keyframes crossing cut
  const txt = splitStops(
    [
      { at: 0, value: 'Hello' },
      { at: 3, value: 'World' },
    ],
    1.5,
    true,
  );
  assert.deepEqual(txt.head, [
    { at: 0, value: 'Hello' },
    { at: 1.5, value: 'Hello' },
  ]);
  assert.deepEqual(txt.tail, [
    { at: 0, value: 'Hello' },
    { at: 1.5, value: 'World' },
  ]);

  const bools = splitStops(
    [
      { at: 0, value: true },
      { at: 2, value: false },
    ],
    1,
    true,
  );
  assert.deepEqual(bools.head, [
    { at: 0, value: true },
    { at: 1, value: true },
  ]);
  assert.deepEqual(bools.tail, [
    { at: 0, value: true },
    { at: 1, value: false },
  ]);
});

test('split_element on TSX layer composition places second half directly above original and splits layer + child node keyframes cleanly', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'layers.tsx');
  fs.writeFileSync(
    file,
    `export default (
  <Composition id="layers" width={1280} height={720} fps={30} duration={6}>
    <Layer id="bg" start={0} duration={6}>
      <Rect id="r" x={0} y={0} w={1280} h={720} fill="#111111" />
      <Draw id="d" in={ref('r')} />
      <Output id="o" in={ref('d')} />
    </Layer>
    <Layer id="hero" start={1} duration={4} opacity={[{ at: 0, value: 0 }, { at: 4, value: 1 }]}>
      <Rect
        id="box"
        x={[{ at: 0, value: 100 }, { at: 4, value: 500, ease: [0.4, 0, 0.2, 1] }]}
        y={[{ at: 0, value: 50 }, { at: 1, value: 150 }]}
        w={[{ at: 3, value: 200 }, { at: 4, value: 400 }]}
        h={100}
        fill={[{ at: 0, value: '#ff0000' }, { at: 4, value: '#0000ff' }]}
      />
      <Draw id="draw" in={ref('box')} />
      <Blur id="blur" in={ref('draw')} radius={[{ at: 0, value: 0 }, { at: 2, value: 16 }]} />
      <Output id="out" in={ref('blur')} />
    </Layer>
    <Text id="title" start={0} duration={6} text={[{ at: 0, value: 'First' }, { at: 4, value: 'Second' }]} x={640} y={100} />
    <Layer id="locked" start={0} duration={6} locked={true}>
      <Rect id="lr" x={0} y={0} w={10} h={10} fill="#ffffff" />
      <Draw id="ld" in={ref('lr')} />
      <Output id="lo" in={ref('ld')} />
    </Layer>
  </Composition>
);
`,
  );
  const ctx = createContext(dir);
  const res = (await registry.run('split_element', { composition: 'layers', element: 'hero', at: 3 }, ctx)) as {
    added: string;
    elements: { element: string; start: number; end: number }[];
  };
  assert.equal(res.added, 'hero-2');
  assert.deepEqual(res.elements, [
    { element: 'hero', start: 1, end: 3 },
    { element: 'hero-2', start: 3, end: 5 },
  ]);
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  // Stacking order: hero-2 is directly after hero (drawn immediately above hero, below title)
  assert.deepEqual(
    tree.root[0]!.children.map((c) => c.id),
    ['bg', 'hero', 'hero-2', 'title', 'locked'],
  );
  // Layer-level attribute (linear crossing cut = 2)
  assert.deepEqual(stops(tree, 'layers/hero', 'opacity'), [
    [0, 0],
    [2, 0.5],
  ]);
  assert.deepEqual(stops(tree, 'layers/hero-2', 'opacity'), [
    [0, 0.5],
    [2, 1],
  ]);
  // Child node x (bezier crossing cut = 2)
  const headX = valueOf(el(tree, 'layers/hero/box').el.attrs.x!) as { kind: 'keys'; stops: Stop[] };
  const tailX = valueOf(el(tree, 'layers/hero-2/box').el.attrs.x!) as { kind: 'keys'; stops: Stop[] };
  assert.equal(headX.stops[1]!.at, 2);
  assert.equal(tailX.stops[0]!.at, 0);
  assert.equal(headX.stops[1]!.value, tailX.stops[0]!.value);
  assert.ok(Array.isArray(headX.stops[1]!.ease));
  assert.ok(Array.isArray(tailX.stops[1]!.ease));
  // Child node y (all before cut = 2 -> second half holds 150 at local 0)
  assert.deepEqual(stops(tree, 'layers/hero/box', 'y'), [
    [0, 50],
    [1, 150],
  ]);
  assert.deepEqual(stops(tree, 'layers/hero-2/box', 'y'), [[0, 150]]);
  // Child node w (all after cut = 2 -> first half holds 200, second keeps rebased [1, 200], [2, 400])
  assert.deepEqual(stops(tree, 'layers/hero/box', 'w'), [[0, 200]]);
  assert.deepEqual(stops(tree, 'layers/hero-2/box', 'w'), [
    [1, 200],
    [2, 400],
  ]);
  // Child node fill (color crossing cut = 2)
  assert.deepEqual(stops(tree, 'layers/hero/box', 'fill'), [
    [0, '#ff0000'],
    [2, '#800080'],
  ]);
  assert.deepEqual(stops(tree, 'layers/hero-2/box', 'fill'), [
    [0, '#800080'],
    [2, '#0000ff'],
  ]);
  // Child node Blur radius (exact keyframe at cut = 2)
  assert.deepEqual(stops(tree, 'layers/hero/blur', 'radius'), [
    [0, 0],
    [2, 16],
  ]);
  assert.deepEqual(stops(tree, 'layers/hero-2/blur', 'radius'), [[0, 16]]);

  // Discrete Text keyframes crossing split
  await registry.run('split_element', { composition: 'layers', element: 'title', at: 2 }, ctx);
  const afterText = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(stops(afterText, 'layers/title', 'text'), [
    [0, 'First'],
    [2, 'First'],
  ]);
  assert.deepEqual(stops(afterText, 'layers/title-2', 'text'), [
    [0, 'First'],
    [2, 'Second'],
  ]);

  // Refused on locked layer
  await assert.rejects(registry.run('split_element', { composition: 'layers', element: 'locked', at: 3 }, ctx), /locked/);
});

test('keyframes moved, eased and removed; refused onto another or down to none', () => {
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
  for (const bad of [
    { at: [1], move: 1 },
    { at: [0, 1, 2], remove: true },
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
