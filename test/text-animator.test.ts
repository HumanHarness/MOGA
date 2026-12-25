// A text's animator as the Studio's 逐字动画 group reads and writes it (core/text-animator.ts,
// docs/decisions/text-animators.md): units counted as the engine counts them, the cascade and the stagger its end sets,
// element_params grouping a text's animator, + and remove written through set_tsx_attrs, compiled by the engine, and a
// text turned into nodes (convert_text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { ElementParams } from '../core/params.ts';
import {
  addUnitValue,
  cascade,
  entranceSource,
  isAnimatorAttr,
  removeAnimator,
  STAGGER_FROM,
  staggerTo,
  unitCount,
  unitDelays,
  unitMarks,
  PRESETS,
  presetSets,
} from '../core/text-animator.ts';
import { delaySource } from '../core/text-convert.ts';
import type { TsxTree } from '../core/tsx-tree.ts';

/** The engine's delays for 8 units shuffled by staggerSeed 3, 0.1 s apart (format.rs, the same test). */
const RANDOM_3 = [0.3, 0.4, 0.5, 0.7, 0.1, 0.2, 0.6, 0];

test('units are counted as the engine splits them', () => {
  assert.equal(unitCount('Make it move', 'chars'), 10, 'spaces are no unit');
  assert.equal(unitCount('Make it  move', 'words'), 3);
  assert.equal(unitCount('让它 动起来 now', 'auto'), 6, 'a CJK character each, a Latin word each');
  assert.equal(unitCount('two\nlines', 'lines'), null, 'only the laid-out text knows its lines');
});

test('the cascade runs to when the last unit lands, and its end dragged sets the stagger', () => {
  const c = cascade([0.2, 0.6], unitDelays(5, 0.05))!;
  assert.equal(c.from, 0.2);
  assert.ok(Math.abs(c.to - 0.8) < 1e-9);
  assert.deepEqual(
    c.starts.map((s) => +s.toFixed(3)),
    [0.2, 0.25, 0.3, 0.35, 0.4],
  );
  assert.equal(cascade([], unitDelays(5, 0.05)), null);
  assert.equal(staggerTo([0.2, 0.6], 5, 1.0), 0.1);
  assert.equal(staggerTo([0.2, 0.6], 5, 0.1), 0, 'never below 0');
  assert.equal(staggerTo([0.2, 0.6], 1, 3), 0, 'one unit has no stagger');
  assert.equal(staggerTo([0.2, 0.6], 5, 0.8, 'center'), 0.1, 'the middle out takes half the steps');
});

// the same cases as the engine's a_split_text_orders_and_spreads_its_units_delays (format.rs), so the ticks fall where
// the units start
test('units start in the order and spread the engine times them', () => {
  const d = (n: number, from?: string, seed?: number, ease?: string) => unitDelays(n, 0.1, from, seed, ease).map((x) => Math.round(x * 1000) / 1000);
  assert.deepEqual(d(5), [0, 0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(d(5, 'end'), [0.4, 0.3, 0.2, 0.1, 0]);
  assert.deepEqual(d(5, 'center'), [0.2, 0.1, 0, 0.1, 0.2]);
  assert.deepEqual(d(4, 'center'), [0.1, 0, 0, 0.1]);
  assert.deepEqual(d(5, 'edges'), [0, 0.1, 0.2, 0.1, 0]);
  assert.deepEqual(d(8, 'random', 3), RANDOM_3);
  const eased = d(5, 'start', 0, 'in');
  assert.deepEqual([eased[0], eased[4]], [0, 0.4]);
  assert.ok(eased[1]! < 0.1 && eased[2]! < 0.2 && eased[3]! < 0.3, String(eased));
  assert.deepEqual(d(1, 'center'), [0]);
  assert.deepEqual(STAGGER_FROM, ['start', 'end', 'center', 'edges', 'random']);
});

test('+ writes an entrance, and split and stagger only when the text has none', () => {
  assert.equal(entranceSource('unitY', 1.2), "{[{ at: 1.2, value: 40 }, { at: 1.6, value: 0, ease: 'out(3)' }]}");
  assert.deepEqual(
    addUnitValue(new Set(['text']), 'unitOpacity', 0).map((s) => s.attr),
    ['split', 'stagger', 'unitOpacity'],
  );
  assert.deepEqual(
    addUnitValue(new Set(['split', 'stagger']), 'unitOpacity', 0).map((s) => s.attr),
    ['unitOpacity'],
  );
  assert.deepEqual(removeAnimator(['text', 'split', 'stagger', 'unitY', 'size']), [
    { attr: 'split', value: null },
    { attr: 'stagger', value: null },
    { attr: 'unitY', value: null },
  ]);
  assert.ok(!isAnimatorAttr('opacity'));
});

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={3}>
    <Text id="title" text="让它动起来" size={96} x={640} y={360} />
  </Composition>
);
`;

test('a text animator added and taken away through set_tsx_attrs, grouped by element_params', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), SOURCE);
  const ctx = createContext(dir);
  const read = async () => (await registry.run('element_params', { composition: 'film', element: 'title' }, ctx)) as ElementParams;
  const sets = (s: { attr: string; value: string | null }[]) =>
    registry.run(
      'set_tsx_attrs',
      {
        path: 'compositions/film.tsx',
        sets: s.map((x) => ({ element: 'title', ...x })),
      },
      ctx,
    );

  const before = await read();
  await sets(addUnitValue(new Set(before.params.map((p) => p.name)), 'unitY', 0.5));
  const after = await read();
  const by = Object.fromEntries(after.params.map((p) => [p.name, p]));
  assert.equal(by.split!.value, 'auto');
  assert.equal(by.stagger!.value, 0.04);
  assert.equal(by.unitY!.group, 'units');
  assert.equal(by.unitY!.unit, 'px');
  assert.ok(by.unitY!.keyable);
  assert.deepEqual(
    by.unitY!.stops!.map((s) => [s.t, s.v]),
    [
      [0.5, 40],
      [0.9, 0],
    ],
  );
  assert.equal(by.text!.group, undefined, "the text's own values stay out of the group");
  const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as {
    issues: { rule: string }[];
  };
  assert.ok(!lint.issues.some((i) => /compile|unknown/.test(i.rule)), JSON.stringify(lint.issues));

  await sets(removeAnimator(after.params.map((p) => p.name)));
  const gone = await read();
  assert.deepEqual(gone.params.map((p) => p.name).filter(isAnimatorAttr), []);
});

test('the preview numbers units in the order they start and marks the ones moving at the playhead', () => {
  // from the middle out, 5 units 0.5 s apart, keyed from 0 to 1 s on a text starting at 2 s
  const delays = unitDelays(5, 0.5, 'center');
  const at = (t: number) => unitMarks(delays, [0, 1], 2, t);
  assert.deepEqual(
    at(2.2).map((m) => m.order),
    [3, 2, 1, 2, 3],
  );
  assert.deepEqual(
    at(2.2).map((m) => m.moving),
    [false, false, true, false, false],
  );
  // at 3.2 s the middle has landed, its neighbours move and the ends have started
  assert.deepEqual(
    at(3.2).map((m) => m.moving),
    [true, true, false, true, true],
  );
  // one keyframe alone moves nothing
  assert.ok(unitMarks(delays, [0.5], 2, 2.5).every((m) => !m.moving));
});

test("each preset is written as the text's own animator, replacing the one it had, and lints clean", async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), SOURCE);
  const ctx = createContext(dir);
  const read = async () => (await registry.run('element_params', { composition: 'film', element: 'title' }, ctx)) as ElementParams;
  const sets = (s: { attr: string; value: string | null }[]) =>
    registry.run('set_tsx_attrs', { path: 'compositions/film.tsx', sets: s.map((x) => ({ element: 'title', ...x })) }, ctx);
  // something to replace: a stagger from the end and a unit value no preset writes in that way
  await sets([...addUnitValue(new Set(), 'unitScale', 0), { attr: 'staggerFrom', value: '"end"' }]);
  for (const p of PRESETS) {
    const before = new Set((await read()).params.map((x) => x.name));
    await sets(presetSets(before, p.id, 0.5));
    const by = Object.fromEntries((await read()).params.map((x) => [x.name, x]));
    const animator = Object.keys(by).filter(isAnimatorAttr).sort();
    const wrote = [
      'split',
      'stagger',
      ...(p.from ? ['staggerFrom'] : []),
      ...(p.mask ? ['unitMask'] : []),
      ...(p.originY !== undefined ? ['unitOriginY'] : []),
      ...(p.glyphs ? ['glyphs'] : []),
      ...p.keys.map((k) => k.attr),
    ].sort();
    assert.deepEqual(animator, wrote, p.id);
    for (const k of p.keys)
      assert.deepEqual(
        by[k.attr]!.stops!.map((s) => +s.t.toFixed(3)),
        k.keys.map(([dt]) => +(0.5 + dt).toFixed(3)),
        `${p.id} ${k.attr}`,
      );
    const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as { issues: { rule: string; message?: string }[] };
    assert.ok(!lint.issues.some((i) => /compile|unknown|bad-value/.test(i.rule)), `${p.id}: ${JSON.stringify(lint.issues)}`);
  }
});

// 转为逐字节点 and 转为轮廓 (docs/decisions/text-animators.md §6): the text's moves kept as nodes
test("a unit's delay as an expression of p is the delay the engine gives it", () => {
  const run = (src: string, i: number, n: number) =>
    new Function('p', 'floor', 'abs', 'max', 'pow', `return ${src};`)({ i, n }, Math.floor, Math.abs, Math.max, Math.pow) as number;
  for (const n of [1, 2, 5, 8])
    for (const from of ['start', 'end', 'center', 'edges', 'random'])
      for (const ease of ['linear', 'in', 'out', 'inOut']) {
        const src = delaySource(0.1, from, ease, 3, n)!;
        const want = unitDelays(n, 0.1, from, 3, ease);
        want.forEach((d, i) => assert.ok(Math.abs(run(src, i, n) - d) < 1e-6, `${n} ${from} ${ease} unit ${i}: ${src}`));
      }
  assert.equal(delaySource(0.1, 'random', 'linear', 3, null), null, 'a shuffle of units not counted cannot be written');
  assert.equal(delaySource(0.1, 'center', 'linear', 0, null), 'floor(abs(2 * p.i - (p.n - 1)) / 2) * 0.1', 'an order by p needs no count');
});

const ANIMATED = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={3}>
    <Group id="g">
      <Text id="title" text="让它 move 起来" size={96} x={640} y={300} color="#f5a524" start={0.2} opacity={0.9} split="auto" stagger={0.05} staggerFrom="center" unitY={[{ at: 0, value: 40 }, { at: 0.4, value: 0, ease: 'out(3)' }]} unitScale={0.9} />
      <Text id="flip" text="Flip" size={96} x={640} y={500} split="auto" unitOriginY={0.85} unitRotateX={[{ at: 0, value: -90 }, { at: 0.6, value: 0 }]} />
      <Text id="plain" text="Still" size={token("video.type.headline")} x={640} y={600} />
    </Group>
  </Composition>
);
`;

test('a text becomes a <Units> playing its animator as node keyframes, or an <Outline>, and lints clean', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), ANIMATED);
  const ctx = createContext(dir);
  const convert = (element: string, to: string) => registry.run('convert_text', { path: 'compositions/film.tsx', element, to }, ctx);
  const made = (await convert('title', 'units')) as { tree: TsxTree; units: string; unit: string };
  assert.deepEqual([made.units, made.unit], ['title-units', 'title-unit']);
  const units = made.tree.root[0]!.children[0]!.children[0]!;
  assert.equal(units.tag, 'Units');
  // its place and time on the <Units>, its look on the text, its moves on the unit child
  assert.deepEqual(Object.keys(units.attrs).sort(), ['opacity', 'split', 'start', 'x', 'y']);
  assert.deepEqual(
    units.children.map((c) => c.id),
    ['title', 'title-unit'],
  );
  assert.deepEqual(Object.keys(units.children[0]!.attrs).sort(), ['color', 'size', 'text']);
  const unit = units.children[1]!.attrs;
  assert.equal(unit.scale, '{0.9}');
  assert.match(unit.y!, /keys: \[\{at: 0, value: 40\}, \{at: 0\.4, value: 0, ease: 'out\(3\)'\}\], expr: \(value, t, p\) => valueAt\(t - \(floor\(abs/);
  await assert.rejects(convert('flip', 'units'), /turns its units about a point below their middle \(unitOriginY\)/);
  await assert.rejects(convert('plain', 'units'), /has no animator/);
  const outlined = (await convert('flip', 'outline')) as { tree: TsxTree; outline: string; dropped: string[] };
  assert.deepEqual(outlined.dropped.sort(), ['split', 'unitOriginY', 'unitRotateX']);
  const outline = outlined.tree.root[0]!.children[0]!.children[1]!;
  assert.deepEqual([outline.tag, outline.id, outline.attrs.fill], ['Outline', 'flip-outline', '"#000"']);
  assert.deepEqual(Object.keys(outline.children[0]!.attrs).sort(), ['size', 'text', 'x', 'y']);
  const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as { issues: { rule: string; message?: string }[] };
  assert.deepEqual(lint.issues, []);
});
