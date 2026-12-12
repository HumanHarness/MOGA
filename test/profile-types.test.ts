// profile names each element's type, in the composition and every one nested in it (ops/registry/profile.ts): nested
// compositions share one `nested` map, so walking it must stop at one already seen (it overflowed the stack before).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { typesOf } from '../ops/registry/profile.ts';
import type { Compiled } from '../core/types.ts';

test('a composition nested in another is walked once, however the nested map points back', () => {
  const nested: Record<string, Compiled> = {};
  const shot = { groups: [{ layers: [{ id: 'code', type: 'code' }] }], nested } as unknown as Compiled;
  const film = {
    groups: [
      {
        layers: [
          { id: 'title', type: 'text' },
          { id: 'shot', type: 'composition' },
        ],
      },
    ],
    nested,
  } as unknown as Compiled;
  nested.shot = shot;
  nested.film = film;
  assert.deepEqual(
    [...typesOf(film)],
    [
      ['title', 'text'],
      ['shot', 'composition'],
      ['code', 'code'],
    ],
  );
});
