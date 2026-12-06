// Design lint, effect/*: React effect hooks only in the player adapters, and NSH effect() only where it was before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEffects, nshEffects, reactEffects, tightenEffects } from '../scripts/effects.ts';

test('React effect hooks are refused outside the player adapters, and a comment naming one is not a use', () => {
  const text = "import { useEffect } from 'react';\n// useLayoutEffect in a comment\nReact.useLayoutEffect(() => {});\n";
  assert.deepEqual(reactEffects(text), [1, 3]);
  assert.deepEqual(
    checkEffects([{ rel: 'web/src/a.tsx', text }], {}).map((f) => [f.rule, f.line]),
    [
      ['effect/react', 1],
      ['effect/react', 3],
    ],
  );
  assert.deepEqual(checkEffects([{ rel: 'packages/player/react.ts', text }], {}), []);
});

test("NSH effect() counts only nsh's own, by its alias too, and may only go down", () => {
  const text = "import { computed, effect as fx } from 'nsh';\nfx(() => {});\nobj.fx(() => {});\neffect(() => {});\n";
  assert.deepEqual(nshEffects(text), [2]);
  assert.deepEqual(nshEffects('effect(() => {});\n'), []);
  const two = "import { effect } from 'nsh';\neffect(() => {});\neffect(() => {});\n";
  assert.equal(checkEffects([{ rel: 'studio/a.tsx', text: two }], { 'studio/a.tsx': 2 }).length, 0);
  assert.equal(checkEffects([{ rel: 'studio/a.tsx', text: two }], { 'studio/a.tsx': 1 }).length, 2);
  assert.equal(checkEffects([{ rel: 'studio/b.tsx', text: two }], {}).length, 2);
  assert.deepEqual(tightenEffects([{ rel: 'studio/a.tsx', text: two }], { 'studio/a.tsx': 5, 'studio/gone.tsx': 1 }), { 'studio/a.tsx': 2 });
});
