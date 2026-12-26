// The bytes the web version's preview and its Studio pass as text (core/base64.ts), by the browser's own way and by the
// one for a browser without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromBase64, toBase64 } from '../core/base64.ts';

const all = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) ^ (i >> 8));
const check = () => {
  for (const n of [0, 1, 2, 3, 4, 5, 255, 256, 0x8000, 0x8001, all.length]) {
    const text = toBase64(all.subarray(0, n));
    assert.equal(text, Buffer.from(all.subarray(0, n)).toString('base64'));
    assert.deepEqual(fromBase64(text), all.slice(0, n));
  }
  assert.throws(() => fromBase64('not base64!'));
};

test('bytes come back as they were, with the methods of the platform and without', () => {
  check();
  const names = [
    [Uint8Array.prototype, 'toBase64'],
    [Uint8Array, 'fromBase64'],
  ] as const;
  const had = names.map(([on, name]) => Object.getOwnPropertyDescriptor(on, name));
  try {
    names.forEach(([on, name], i) => Object.defineProperty(on, name, { ...had[i], value: undefined, configurable: true }));
    check();
  } finally {
    names.forEach(([on, name], i) => (had[i] ? Object.defineProperty(on, name, had[i]) : delete (on as unknown as Record<string, unknown>)[name]));
  }
});
