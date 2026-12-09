import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64 } from '../studio/features/base64.ts';

test('base64 in plain script gives what Node gives, for every length mod 3 and every byte', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (const n of [0, 1, 2, 3, 4, 5, 255, 256]) assert.equal(base64(all.subarray(0, n)), Buffer.from(all.subarray(0, n)).toString('base64'));
});
