// A text's animator as the Studio's 逐字动画 group reads and writes it (core/text-animator.ts,
// docs/decisions/text-animators.md): units counted as the engine counts them, the cascade and the stagger its end sets,
// element_params grouping a text's animator, and + and remove written through set_tsx_attrs, compiled by the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { ElementParams } from '../core/params.ts';
import { addUnitValue, cascade, entranceSource, isAnimatorAttr, removeAnimator, staggerTo, unitCount } from '../core/text-animator.ts';

test('units are counted as the engine splits them', () => {
  assert.equal(unitCount('Make it move', 'chars'), 10, 'spaces are no unit');
  assert.equal(unitCount('Make it  move', 'words'), 3);
  assert.equal(unitCount('让它 动起来 now', 'auto'), 6, 'a CJK character each, a Latin word each');
  assert.equal(unitCount('two\nlines', 'lines'), null, 'only the laid-out text knows its lines');
});

test('the cascade runs to when the last unit lands, and its end dragged sets the stagger', () => {
  const c = cascade([0.2, 0.6], 0.05, 5)!;
  assert.equal(c.from, 0.2);
  assert.ok(Math.abs(c.to - 0.8) < 1e-9);
  assert.deepEqual(
    c.starts.map((s) => +s.toFixed(3)),
    [0.2, 0.25, 0.3, 0.35, 0.4],
  );
  assert.equal(cascade([], 0.05, 5), null);
  assert.equal(staggerTo([0.2, 0.6], 5, 1.0), 0.1);
  assert.equal(staggerTo([0.2, 0.6], 5, 0.1), 0, 'never below 0');
  assert.equal(staggerTo([0.2, 0.6], 1, 3), 0, 'one unit has no stagger');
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
