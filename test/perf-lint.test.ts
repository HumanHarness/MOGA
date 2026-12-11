import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { checkExpensiveGates, checkMoveHandlers, checkPerf } from '../scripts/perf-lint.ts';

test('perf/expensive-gate: a call that draws frames names what bounds it', () => {
  // #813's shape: a still asked wherever the toolbar's card is drawn, on every move of the start chip
  const bare = `const url = () => op<{ file: string }[]>('still', { composition, t: [start()] });`;
  assert.equal(checkExpensiveGates([{ rel: 'a.tsx', text: bare }])[0]?.rule, 'perf/expensive-gate');
  assert.equal(checkExpensiveGates([{ rel: 'a.tsx', text: `void rpc('render', input, w);` }]).length, 1);
  const named = (g: string) => [{ rel: 'a.tsx', text: `if (!asked.has(k)) {\n  // perf: ${g}\n  void op<{ file: string }[]>('still', { composition });\n}` }];
  for (const g of ['once per still', 'at rest (working())', 'background', 'on click']) assert.deepEqual(checkExpensiveGates(named(g)), [], g);
  // a reason that is no gate is named as such
  assert.match(checkExpensiveGates(named('it is fine'))[0]!.message, /names no known gate/);
  // cheap operations need nothing
  assert.deepEqual(checkExpensiveGates([{ rel: 'a.tsx', text: `op('timeline', { composition })` }]), []);
});

test('perf/move-network: no request straight from a move, wheel, scroll or resize handler', () => {
  assert.equal(checkMoveHandlers([{ rel: 'a.tsx', text: `<View onPointerMove={(e) => void op('near', { t: at(e) })} />` }])[0]?.rule, 'perf/move-network');
  assert.equal(checkMoveHandlers([{ rel: 'a.ts', text: `addEventListener('wheel', () => { fetch('/x'); });` }]).length, 1);
  assert.deepEqual(
    checkMoveHandlers([{ rel: 'a.tsx', text: `<View onPointerMove={(e) => held.set(at(e))} onPointerUp={() => void op('near', { t: held() })} />` }]),
    [],
  );
});

test('the repository keeps the perf rules', () => {
  assert.deepEqual(checkPerf(path.join(import.meta.dirname, '..')), []);
});
